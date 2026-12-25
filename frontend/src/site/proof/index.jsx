import Test from './Test.jsx'
import Survival from './Survival.jsx'
import './proof.css'

export default function Proof({ preset }) {
  return <section className="sec" id="proof"><Test bench={preset.benchmark} /><Survival preset={preset} /></section>
}
