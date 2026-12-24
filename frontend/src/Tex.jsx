import katex from 'katex'
import 'katex/dist/katex.min.css'

export default function Tex({ children, block }) {
  return <span className={block ? 'tex block' : 'tex'}
    dangerouslySetInnerHTML={{ __html: katex.renderToString(children, { throwOnError: false, displayMode: !!block }) }} />
}
