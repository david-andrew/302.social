// SPDX-License-Identifier: AGPL-3.0-only
// Synthetic media with no physical input or output.
export function media() {
  globalThis.captures = []
  globalThis.contexts = []
  navigator.mediaDevices.getUserMedia = async ({ audio, video }) => {
    const stream = new MediaStream()
    if (audio) {
      const ctx = new AudioContext()
      contexts.push(ctx)
      const dest = ctx.createMediaStreamDestination()
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()
      gain.gain.value = 0.01
      oscillator.connect(gain).connect(dest)
      oscillator.start()
      stream.addTrack(dest.stream.getAudioTracks()[0])
    }
    if (video) {
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 180
      const ctx = canvas.getContext('2d')
      const track = canvas.captureStream(10).getVideoTracks()[0]
      const draw = () => {
        ctx.fillStyle = '#102f26'
        ctx.fillRect(0, 0, 320, 180)
        ctx.fillStyle = '#fafafa'
        ctx.font = '18px sans-serif'
        ctx.fillText('Camera test', 108, 96)
        if (track.readyState === 'live') requestAnimationFrame(draw)
      }
      draw()
      stream.addTrack(track)
    }
    captures.push(...stream.getTracks())
    return stream
  }
}
