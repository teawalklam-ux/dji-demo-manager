import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import JsBarcode from 'jsbarcode'
import { BarcodeScanner } from '../src/components/barcode/barcode-scanner'
import '../src/index.css'

const params = new URLSearchParams(location.search)
const mode = params.get('mode') === 'mixed' ? 'mixed' : 'barcode'
const failFirst = params.get('deny') === '1'

const sample = document.createElement('canvas')
JsBarcode(sample, '5901234123457', { format: 'EAN13', width: 4, height: 80, displayValue: false, margin: 16 })
const state = { attempts: 0, requestedWidth: 0 }
Object.defineProperty(window, '__scannerTest', { value: state })

navigator.mediaDevices.getUserMedia = async (constraints) => {
  state.attempts++
  const width = typeof constraints?.video === 'object' && constraints.video.width
  state.requestedWidth = typeof width === 'object' ? width.ideal ?? 0 : 0
  if (failFirst && state.attempts === 1) {
    throw new DOMException('Permission denied (synthetic)', 'NotAllowedError')
  }
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 360
  const ctx = canvas.getContext('2d')!
  const frame = () => {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(sample, (canvas.width - sample.width) / 2, (canvas.height - sample.height) / 2)
  }
  frame()
  const stream = canvas.captureStream(15)
  const timer = window.setInterval(() => {
    if (stream.getVideoTracks().every(t => t.readyState === 'ended')) window.clearInterval(timer)
    else frame()
  }, 65)
  return stream
}

function Fixture() {
  const [open, setOpen] = useState(false)
  const [barcode, setBarcode] = useState('')
  return <main>
    <button onClick={() => setOpen(true)}>Open scanner</button>
    <output data-testid="barcode">{barcode}</output>
    <BarcodeScanner open={open} onOpenChange={setOpen} onScan={setBarcode} mode={mode} />
  </main>
}

createRoot(document.getElementById('root')!).render(<Fixture />)
