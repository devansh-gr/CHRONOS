export const C = {
  ink: '#e3e5e8', muted: '#8a919b', faint: '#5c636d', line: '#262a31', grid: '#1d2126', axis: '#3a4048',
  plot: '#0c0e11', accent: '#e0a23a', unc: '#8e9aa8', ctl: '#5ab4e8', u: '#cc79a7', good: '#3fb27f', bad: '#e0605a',
  cloud: '#cbc4b4',
}
// Okabe-Ito based, reordered for a dark ground; the reference trajectory is near-white.
export const TRAJ = ['#ededed', '#56b4e9', '#e69f00', '#009e73', '#f0e442', '#cc79a7', '#d55e00', '#7fb2e5',
  '#a6d854', '#ff9da7', '#9edae5', '#c5b0d5', '#ffbb78', '#98df8a', '#f7b6d2', '#bbbbbb']
export const ORBIT = { 1: '#e0a23a', 2: '#b99bff' }

const axis = {
  gridcolor: C.grid, zerolinecolor: C.axis, linecolor: C.axis, showline: true, mirror: true, ticks: 'outside',
  tickcolor: C.axis, ticklen: 4, tickfont: { size: 11, color: C.muted }, title: { font: { size: 12, color: C.muted }, standoff: 8 },
}

export function layout(o = {}) {
  const out = {
    paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: C.plot, font: { family: 'Inter, system-ui, sans-serif', size: 12, color: C.ink },
    margin: { l: 58, r: 14, t: 26, b: 46 }, showlegend: false, hovermode: 'closest', dragmode: 'zoom',
    hoverlabel: { bgcolor: '#1a1e23', bordercolor: C.line, font: { family: 'JetBrains Mono, monospace', size: 11, color: C.ink } },
  }
  for (const [k, v] of Object.entries(o)) {
    if (/^[xy]axis\d*$/.test(k)) {
      const t = typeof v.title === 'string' ? { text: v.title } : v.title || {}
      out[k] = { ...axis, ...v, title: { ...axis.title, ...t } }
    } else out[k] = v
  }
  return out
}
