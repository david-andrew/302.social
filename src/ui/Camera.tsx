import { readQr } from 'llap/events'
import { useEffect, useRef, useState } from 'react'
import { CameraOff } from 'lucide-react'

export function Camera({ read }: { read: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const latest = useRef(read)
  latest.current = read
  const [error, setError] = useState(false)
  useEffect(() => {
    let disposed = false,
      stream: MediaStream | undefined,
      timer: number | undefined
    const stop = () => {
      window.clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
    async function start() {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      if (disposed) {
        stop()
        return
      }
      const el = video.current!
      el.srcObject = stream
      await el.play()
      const { default: scan } = await import('jsqr')
      const canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d', { willReadFrequently: true })!
      function tick() {
        if (disposed) return
        if (el.videoWidth && el.videoHeight) {
          canvas.width = 480
          canvas.height = (480 * el.videoHeight) / el.videoWidth
          ctx.drawImage(el, 0, 0, canvas.width, canvas.height)
          const frame = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const result = scan(frame.data, frame.width, frame.height, {
            inversionAttempts: 'dontInvert',
          })
          const id = result ? readQr(result.data) : undefined
          if (id) latest.current(id)
        }
        timer = window.setTimeout(tick, 300)
      }
      tick()
    }
    start().catch(() => {
      stop()
      if (!disposed) setError(true)
    })
    return () => {
      disposed = true
      stop()
    }
  }, [])
  return error ? (
    <div className="camera errorCam">
      <CameraOff />
      Camera unavailable. Use their code below.
    </div>
  ) : (
    <video muted playsInline ref={video} className="camera" />
  )
}
