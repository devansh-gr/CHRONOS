import { useEffect, useRef } from 'react'
import Plotly from 'plotly.js-dist-min'

const CONFIG = { displaylogo: false, responsive: true, scrollZoom: true,
  modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d', 'toggleSpikelines'] }

// Thin wrapper: Plotly.react on every data/layout change; onReady hands back the div for fast restyles.
export default function Plot({ data, layout, onReady, onClick, className }) {
  const ref = useRef(null)
  const click = useRef(onClick)
  click.current = onClick
  useEffect(() => {
    const el = ref.current
    Plotly.react(el, data, layout, CONFIG).then(() => {
      if (!el._chronosBound) { el.on('plotly_click', e => click.current?.(e)); el._chronosBound = true }
      onReady?.(el)
    })
  }, [data, layout]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = ref.current
    const ro = new ResizeObserver(() => el.data && Plotly.Plots.resize(el))
    ro.observe(el)
    return () => { ro.disconnect(); Plotly.purge(el) }
  }, [])
  return <div ref={ref} className={className || 'plot'} />
}
