/**
 * A bench setup drawn as SVG from `benchSetups.ts`: each part as a small
 * front panel, the cables between them, and the parts this page does not use
 * faded back.
 *
 * Drawn in the path loss guide's language (pathLossGuide/scenes.tsx) --
 * rounded bodies, instrument screens dark in every mode, ports as rings -- so
 * the two pictures of the rig look like one rig.
 *
 * Pointing at a part or a checklist step lights its cables and quiets the
 * rest: on a seven-cable bench the question is usually "where does *this*
 * one go".
 */
import { useId, type ReactNode } from 'react'
import { useSetupColors } from './colors'
import { MONO } from '../../ui/tokens'
import {
  BODY, FRAME, partOn, portPoint, roundedPath, route,
  type BenchSetup, type PageSetup, type PartDef, type WireDef,
} from './benchSetups'

type Colors = ReturnType<typeof useSetupColors>
const useColors = useSetupColors

// ---------------------------------------------------------------- faces

/** A bench instrument: screen on the left, a knob and keys on the right. */
function Panel({ c, w, h, children }: { c: Colors; w: number; h: number; children: ReactNode }) {
  const sw = w * 0.58
  return (
    <g>
      <rect width={w} height={h} rx="10" fill={c.body} stroke={c.bodyStroke} />
      <rect x="1" y={h - 10} width={w - 2} height="9" rx="8" fill={c.bodyShade} />
      <rect x="10" y="10" width={sw} height={h - 20} rx="5" fill={c.screen} />
      <svg x="10" y="10" width={sw} height={h - 20} overflow="hidden">{children}</svg>
      <circle cx={sw + 36} cy="28" r="10" fill={c.body} stroke={c.bodyStroke} strokeWidth="1.5" />
      <line x1={sw + 36} y1="21" x2={sw + 36} y2="25" stroke={c.ink} strokeWidth="2" strokeLinecap="round" />
      {[0, 1, 2].map((i) => (
        <rect key={i} x={sw + 22} y={48 + i * 10} width="28" height="5" rx="2.5" fill={c.key} />
      ))}
    </g>
  )
}

function Face({ part, c }: { part: PartDef; c: Colors }) {
  const { w, h } = BODY[part.kind]
  const sw = w * 0.58, sh = h - 20
  switch (part.kind) {
    case 'spectrum':
      return (
        <Panel c={c} w={w} h={h}>
          {[0.2, 0.35, 0.28, 0.62, 0.9, 0.55, 0.3, 0.42, 0.24].map((v, i) => (
            <rect key={i} x={8 + i * 9.2} y={sh - 6 - v * (sh - 14)} width="5.5" height={v * (sh - 14)} rx="1" fill={c.blue} />
          ))}
        </Panel>
      )
    case 'vna': {
      // An S11 sweep with its dip, over two grid lines.
      const pts = Array.from({ length: 30 }, (_, i) => {
        const x = 6 + (i / 29) * (sw - 12)
        const d = (i - 17) / 4
        return `${x.toFixed(1)},${(14 + 34 * Math.exp(-d * d) + Math.sin(i / 2.4) * 2).toFixed(1)}`
      })
      return (
        <Panel c={c} w={w} h={h}>
          {[1, 2].map((k) => <line key={k} x1="0" x2={sw} y1={(k * sh) / 3} y2={(k * sh) / 3} stroke={c.screenGrid} />)}
          <polyline points={pts.join(' ')} fill="none" stroke={c.amber} strokeWidth="1.6" strokeLinejoin="round" />
        </Panel>
      )
    }
    case 'dc':
      return (
        <Panel c={c} w={w} h={h}>
          <text x={sw - 8} y={sh / 2 - 4} textAnchor="end" fontSize="13" fontFamily={MONO} fill={c.green}>3.600 V</text>
          <text x={sw - 8} y={sh / 2 + 16} textAnchor="end" fontSize="13" fontFamily={MONO} fill={c.amber}>125 mA</text>
        </Panel>
      )
    case 'siggen': {
      const pts = Array.from({ length: 40 }, (_, i) => {
        const x = 6 + (i / 39) * (sw - 12)
        return `${x.toFixed(1)},${(sh / 2 + Math.sin((i / 39) * Math.PI * 4) * 14).toFixed(1)}`
      })
      return (
        <Panel c={c} w={w} h={h}>
          <polyline points={pts.join(' ')} fill="none" stroke={c.green} strokeWidth="1.6" />
        </Panel>
      )
    }
    case 'attenuator':
      return (
        <g>
          <rect width={w} height={h} rx="10" fill={c.body} stroke={c.bodyStroke} />
          <rect x="10" y="10" width="64" height={h - 20} rx="5" fill={c.screen} />
          <text x="66" y={h / 2 - 2} textAnchor="end" fontSize="12" fontFamily={MONO} fill={c.blue}>ATT</text>
          <text x="66" y={h / 2 + 14} textAnchor="end" fontSize="12" fontFamily={MONO} fill={c.blue}>dB</text>
          {/* A resistor ladder: what an attenuator is. */}
          <path
            d={`M86 ${h / 2} h10 l5 -8 l8 16 l8 -16 l8 16 l8 -16 l8 16 l5 -8 h12`}
            fill="none" stroke={c.label} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"
          />
        </g>
      )
    case 'sensor':
      return (
        <g>
          <rect width={w} height={h} rx="14" fill={c.body} stroke={c.bodyStroke} />
          <rect x="10" y="10" width={w - 20} height={h - 20} rx="7" fill={c.screen} />
          <text x={w - 18} y={h / 2 + 5} textAnchor="end" fontSize="14" fontFamily={MONO} fill={c.green}>dBm</text>
          <circle cx="24" cy={h / 2} r="4" fill={c.green} opacity="0.7" />
        </g>
      )
    case 'dut':
      return (
        <g>
          <rect width={w} height={h} rx="8" fill={c.pcb} stroke={c.pcbEdge} strokeWidth="1.5" />
          {/* Traces from both outputs to the radio, and the radio itself. */}
          <path d={`M${w} 26 H${w / 2 + 22}`} stroke={c.pcbTrace} strokeWidth="2" opacity="0.8" />
          <path d={`M${w} 54 H${w - 30} V${h / 2 + 8} H${w / 2 + 22}`} fill="none" stroke={c.pcbTrace} strokeWidth="2" opacity="0.5" />
          <path d={`M78 ${h} V${h / 2 + 18}`} stroke={c.amber} strokeWidth="2" opacity="0.7" />
          <rect x={w / 2 - 22} y={h / 2 - 18} width="44" height="36" rx="4" fill="#12301E" stroke={c.pcbTrace} strokeOpacity="0.5" />
          {[0, 1, 2, 3].map((i) => (
            <g key={i}>
              <line x1={w / 2 - 14 + i * 9.3} x2={w / 2 - 14 + i * 9.3} y1={h / 2 - 22} y2={h / 2 - 18} stroke={c.pcbTrace} />
              <line x1={w / 2 - 14 + i * 9.3} x2={w / 2 - 14 + i * 9.3} y1={h / 2 + 18} y2={h / 2 + 22} stroke={c.pcbTrace} />
            </g>
          ))}
          <circle cx="16" cy="16" r="3.5" fill="none" stroke={c.pcbTrace} opacity="0.6" />
          <circle cx="16" cy={h - 16} r="3.5" fill="none" stroke={c.pcbTrace} opacity="0.6" />
        </g>
      )
    case 'switch':
      return (
        <g>
          <rect width={w} height={h} rx="10" fill={c.body} stroke={c.bodyStroke} />
          {/* Two throws and the common, the blade between them. */}
          <circle cx="22" cy="22" r="3.5" fill={c.label} />
          <circle cx="22" cy="62" r="3.5" fill={c.label} />
          <circle cx={w - 30} cy="42" r="3.5" fill={c.label} />
          <line x1="22" y1="22" x2={w - 30} y2="42" stroke={c.ink} strokeWidth="2" strokeLinecap="round" />
          <line x1="22" y1="62" x2={w - 30} y2="42" stroke={c.label} strokeWidth="1.5" strokeDasharray="3 4" strokeLinecap="round" />
        </g>
      )
    case 'coupler':
      return (
        <g>
          <rect width={w} height={h} rx="10" fill={c.body} stroke={c.bodyStroke} strokeDasharray="4 3" />
          <line x1="0" y1="26" x2={w} y2="26" stroke={c.label} strokeWidth="2" />
          {/* The coupled line, with a leg to each coupled port (CPL IN, CPL OUT). */}
          <rect x="14" y="12" width="92" height="6" rx="3" fill="none" stroke={c.label} strokeWidth="1.5" />
          <line x1="20" y1="0" x2="20" y2="12" stroke={c.label} strokeWidth="1.5" />
          <line x1="100" y1="0" x2="100" y2="12" stroke={c.label} strokeWidth="1.5" />
        </g>
      )
    case 'term':
      return (
        <g>
          <rect width={w} height={h} rx="6" fill={c.body} stroke={c.bodyStroke} />
          <text x={w / 2} y={h / 2 + 4.5} textAnchor="middle" fontSize="12" fontWeight="600" fill={c.ink}>50 Ω</text>
        </g>
      )
    case 'trombone':
      return (
        <g>
          <rect width="58" height={h} rx="10" fill={c.body} stroke={c.bodyStroke} />
          <rect x="8" y="8" width="42" height="20" rx="4" fill={c.screen} />
          <text x="29" y="23" textAnchor="middle" fontSize="12" fontFamily={MONO} fill={c.green}>POS</text>
          <circle cx="29" cy="44" r="8" fill="none" stroke={c.label} strokeWidth="1.5" />
          <text x="29" y="48" textAnchor="middle" fontSize="12" fontWeight="600" fill={c.label}>M</text>
          {/* The line stretcher: an outer tube and the slide inside it. */}
          <rect x="64" y="14" width={w - 64} height={h - 28} rx={(h - 28) / 2} fill={c.body} stroke={c.bodyStroke} />
          <rect x="84" y="22" width={w - 120} height={h - 44} rx={(h - 44) / 2} fill={c.key} />
        </g>
      )
    case 'cable':
      return (
        <g>
          <rect width={w} height={h} rx="10" fill={c.body} stroke={c.bodyStroke} strokeDasharray="4 3" />
          <path
            d={`M0 26 C 30 26, 34 8, 52 8 S 70 44, 86 44 S 106 8, 120 26 L${w} 26`}
            fill="none" stroke={c.port} strokeWidth="2.4" strokeLinecap="round"
          />
        </g>
      )
  }
}

// ---------------------------------------------------------------- pieces

function Port({ c, x, y, side, label }: { c: Colors; x: number; y: number; side: string; label?: string }) {
  const lx = side === 'l' ? x - 9 : x + 9
  const ly = side === 'b' ? y + 18 : y - 9
  return (
    <g>
      <circle cx={x} cy={y} r="5.5" fill={c.body} stroke={c.port} strokeWidth="1.6" />
      <circle cx={x} cy={y} r="2" fill={c.port} />
      {label && (
        <text x={lx} y={ly} textAnchor={side === 'l' ? 'end' : 'start'} fontSize="12" fontWeight="600"
          letterSpacing="0.04em" fill={c.label}>
          {label}
        </text>
      )}
    </g>
  )
}

function Part({ part, c, on, hot, dim, onHover }: {
  part: PartDef; c: Colors; on: boolean; hot: boolean; dim: boolean
  onHover: (id: string | null) => void
}) {
  const { w, h } = BODY[part.kind]
  const cx = part.x + w / 2
  const ny = part.labelAbove ? part.y - 28 : part.y + h + 22
  return (
    <g
      onMouseEnter={() => onHover(part.id)}
      onMouseLeave={() => onHover(null)}
      style={{
        opacity: !on ? 0.3 : dim ? 0.55 : 1,
        filter: on ? undefined : 'grayscale(1)',
        transition: 'opacity 200ms ease',
        cursor: 'default',
      }}
    >
      <g transform={`translate(${part.x} ${part.y})`}>
        {hot && (
          <rect x="-5" y="-5" width={w + 10} height={h + 10} rx="14" fill="none" stroke={c.rf} strokeWidth="2" opacity="0.55" />
        )}
        <Face part={part} c={c} />
      </g>
      {Object.entries(part.ports).map(([k]) => {
        const p = portPoint(part, k)
        return <Port key={k} c={c} x={p.x} y={p.y} side={p.side} label={part.ports[k].label} />
      })}
      {part.kind !== 'term' && (
        <>
          <text x={cx} y={ny} textAnchor="middle" fontSize="14" fontWeight="600" fill={c.ink}>{part.name}</text>
          <text x={cx} y={ny + 16} textAnchor="middle" fontSize="12" fontFamily={MONO} fill={c.label}>
            {on ? part.model : 'not used here'}
          </text>
        </>
      )}
    </g>
  )
}

function Wire({ wire, setup, c, on, hot, dim, markerId }: {
  wire: WireDef; setup: BenchSetup; c: Colors; on: boolean; hot: boolean; dim: boolean; markerId: string
}) {
  const byId = (id: string) => setup.parts.find((p) => p.id === id)!
  const a = portPoint(byId(wire.from[0]), wire.from[1])
  const b = portPoint(byId(wire.to[0]), wire.to[1])
  const d = roundedPath(route(a, b, wire.mid))
  const color = wire.kind === 'dc' ? c.dc : c.rf
  return (
    <g style={{ opacity: !on ? 0.22 : dim ? 0.35 : 1, transition: 'opacity 200ms ease' }}>
      {/* A halo the colour of the canvas, so a crossing reads as one cable
          over another rather than a junction. */}
      <path d={d} fill="none" stroke={c.halo} strokeWidth="8" strokeLinejoin="round" />
      <path
        d={d} fill="none" stroke={color} strokeWidth={hot ? 3.5 : 2.5}
        strokeLinejoin="round" strokeLinecap="round"
        strokeDasharray={wire.kind === 'dc' ? '7 5' : undefined}
        markerEnd={wire.kind === 'rf' ? `url(#${markerId}-rf)` : undefined}
        style={{ transition: 'stroke-width 150ms ease' }}
      />
      {hot && wire.kind === 'rf' && (
        // The way power flows, as dots running along the lit cable only:
        // motion on every cable at once would be noise.
        <path
          d={d} fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"
          strokeDasharray="1 14" opacity="0.9"
          style={{ animation: 'setup-flow 900ms linear infinite' }}
        />
      )}
    </g>
  )
}

// ---------------------------------------------------------------- diagram

export interface SetupDiagramProps {
  setup: BenchSetup
  page: PageSetup
  /** Cables lit from outside (a checklist step pointed at). */
  hotWires: string[]
  /** The part pointed at, lighting its cables. */
  hotPart: string | null
  onHoverPart: (id: string | null) => void
}

export function SetupDiagram({ setup, page, hotWires, hotPart, onHoverPart }: SetupDiagramProps) {
  const c = useColors()
  const uid = useId().replace(/:/g, '')
  const on = (id: string) => partOn(page, setup.parts.find((p) => p.id === id)!)
  const wireOn = (w: WireDef) => on(w.from[0]) && on(w.to[0])
  const partWires = hotPart
    ? setup.wires.filter((w) => w.from[0] === hotPart || w.to[0] === hotPart).map((w) => w.id)
    : []
  const lit = new Set([...hotWires, ...partWires])
  const anyLit = lit.size > 0
  const litParts = new Set(
    setup.wires.filter((w) => lit.has(w.id)).flatMap((w) => [w.from[0], w.to[0]]),
  )
  const fork = setup.fork
  const forkBoth = fork && fork.between.every(on)
  const forkAny = fork && fork.between.some(on)
  const { w: vw, h: vh } = setup.viewBox
  // Every setup in one frame, centred: the same scale for all of them, so a
  // label is one size whichever is shown, and the canvas never changes size
  // when the setup does.
  const dx = (FRAME.w - vw) / 2, dy = (FRAME.h - vh) / 2
  const summary = `${setup.name} setup: ${setup.parts.filter((p) => partOn(page, p)).map((p) => p.name).join(', ')}`

  return (
    <svg
      viewBox={`0 0 ${FRAME.w} ${FRAME.h}`}
      width="100%"
      role="img"
      aria-label={summary}
      style={{ display: 'block', maxHeight: '100%' }}
    >
      <defs>
        <marker id={`${uid}-rf`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1 1 L9 5 L1 9" fill="none" stroke={c.rf} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
        <style>{`
          @keyframes setup-flow { to { stroke-dashoffset: -15; } }
          @media (prefers-reduced-motion: reduce) { [style*="setup-flow"] { animation: none !important; } }
        `}</style>
      </defs>
      <g transform={`translate(${dx} ${dy})`}>

      {setup.wires.map((w) => (
        <Wire
          key={w.id} wire={w} setup={setup} c={c} markerId={uid}
          on={wireOn(w)} hot={lit.has(w.id)} dim={anyLit && !lit.has(w.id)}
        />
      ))}

      {fork && forkAny && (
        <g>
          <circle cx={fork.x} cy={fork.y} r="4.5" fill={c.rf} />
          {forkBoth && (
            // One port, two instruments: only one is cabled, the one
            // chosen at Run.
            <g transform={`translate(${fork.x} ${fork.y - 18})`}>
              <rect x="-15" y="-11" width="30" height="20" rx="10" fill={c.body} stroke={c.rf} strokeWidth="1.2" />
              <text y="4" textAnchor="middle" fontSize="12" fontWeight="600" fill={c.rf}>or</text>
            </g>
          )}
        </g>
      )}

      {setup.parts.map((p) => (
        <Part
          key={p.id} part={p} c={c} on={partOn(page, p)}
          hot={hotPart === p.id}
          dim={anyLit && !litParts.has(p.id) && hotPart !== p.id}
          onHover={onHoverPart}
        />
      ))}
      </g>
    </svg>
  )
}
