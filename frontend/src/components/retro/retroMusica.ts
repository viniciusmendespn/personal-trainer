/**
 * Trilha da retrospectiva, sintetizada na hora com Web Audio: nenhum arquivo para baixar e
 * nenhuma licença de música. Progressão I–vi–IV–V em Dó (festiva, "fim de ano"), 112 bpm:
 * pad suave, arpejo, sininhos na segunda volta, bumbo e chimbal leves.
 *
 * `iniciar()` precisa ser chamado DENTRO do handler do toque (iOS só libera o áudio ali).
 */

const BPM = 112
const COLCHEIA = 60 / BPM / 2
const CHAVE_MUDO = 'retro-musica-mudo'

// Acordes (MIDI): C, Am, F, G — 1 compasso (8 colcheias) cada.
const ACORDES = [
  [60, 64, 67, 72],
  [57, 60, 64, 69],
  [53, 57, 60, 65],
  [55, 59, 62, 67],
]
const BAIXO = [36, 33, 29, 31]
// Melodia dos sininhos (colcheia → nota), 4 compassos; null = pausa.
const MELODIA: (number | null)[] = [
  76, null, 79, null, 84, null, 79, null,
  76, null, 72, null, 76, null, null, null,
  77, null, 81, null, 84, null, 81, null,
  79, null, 74, null, 79, null, null, null,
]

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

class Musica {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private ruido: AudioBuffer | null = null
  private timer: number | null = null
  private passo = 0
  private proximo = 0
  mudo = (() => { try { return localStorage.getItem(CHAVE_MUDO) === '1' } catch { return false } })()

  get tocando() { return this.timer !== null }

  iniciar() {
    if (this.timer !== null) return
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    try {
      this.ctx ??= new AC()
      void this.ctx.resume()
    } catch { return }
    const ctx = this.ctx
    this.master = ctx.createGain()
    this.master.gain.value = 0
    const comp = ctx.createDynamicsCompressor()
    this.master.connect(comp).connect(ctx.destination)
    this.master.gain.linearRampToValueAtTime(this.mudo ? 0 : 0.32, ctx.currentTime + 1.2)
    if (!this.ruido) {
      this.ruido = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate)
      const d = this.ruido.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    }
    this.passo = 0
    this.proximo = ctx.currentTime + 0.08
    this.timer = window.setInterval(() => this.agendar(), 25)
  }

  parar() {
    if (this.timer === null || !this.ctx || !this.master) return
    window.clearInterval(this.timer)
    this.timer = null
    const g = this.master
    const t = this.ctx.currentTime
    g.gain.cancelScheduledValues(t)
    g.gain.setValueAtTime(g.gain.value, t)
    g.gain.linearRampToValueAtTime(0, t + 0.6)
    window.setTimeout(() => g.disconnect(), 800)
  }

  alternarMudo(): boolean {
    this.mudo = !this.mudo
    try { localStorage.setItem(CHAVE_MUDO, this.mudo ? '1' : '0') } catch { /* modo privado */ }
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime
      this.master.gain.cancelScheduledValues(t)
      this.master.gain.setValueAtTime(this.master.gain.value, t)
      this.master.gain.linearRampToValueAtTime(this.mudo ? 0 : 0.32, t + 0.3)
    }
    return this.mudo
  }

  private agendar() {
    const ctx = this.ctx!
    while (this.proximo < ctx.currentTime + 0.12) {
      this.tocarPasso(this.passo, this.proximo)
      this.passo++
      this.proximo += COLCHEIA
    }
  }

  private tocarPasso(p: number, t: number) {
    const compasso = Math.floor(p / 8) % 4
    const col = p % 8
    const volta = Math.floor(p / 32)
    const acorde = ACORDES[compasso]

    if (col === 0) {
      this.pad(acorde, t, COLCHEIA * 8)
      this.nota(hz(BAIXO[compasso]), t, COLCHEIA * 3, 'triangle', 0.22)
    }
    if (col === 4) this.nota(hz(BAIXO[compasso] + 7), t, COLCHEIA * 2, 'triangle', 0.16)
    // arpejo sobe e desce
    const ordem = [0, 1, 2, 3, 2, 1, 2, 3]
    this.nota(hz(acorde[ordem[col]] + 12), t, COLCHEIA * 0.9, 'triangle', 0.07)
    // bateria: entra na segunda volta, para a abertura ficar mais leve
    if (volta >= 1 && col % 2 === 0) this.bumbo(t)
    if (volta >= 1 && col % 2 === 1) this.chimbal(t)
    // sininhos a partir da segunda volta
    const m = MELODIA[p % 32]
    if (volta >= 1 && m !== null) this.sino(hz(m), t)
  }

  private nota(f: number, t: number, dur: number, tipo: OscillatorType, vol: number) {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = tipo
    o.frequency.value = f
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vol, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(this.master!)
    o.start(t)
    o.stop(t + dur + 0.05)
  }

  private pad(notas: number[], t: number, dur: number) {
    const ctx = this.ctx!
    const filtro = ctx.createBiquadFilter()
    filtro.type = 'lowpass'
    filtro.frequency.value = 1400
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.045, t + 0.25)
    g.gain.setValueAtTime(0.045, t + dur - 0.2)
    g.gain.linearRampToValueAtTime(0, t + dur)
    filtro.connect(g).connect(this.master!)
    for (const n of notas) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator()
        o.type = 'sawtooth'
        o.frequency.value = hz(n)
        o.detune.value = det
        o.connect(filtro)
        o.start(t)
        o.stop(t + dur + 0.05)
      }
    }
  }

  private sino(f: number, t: number) {
    const ctx = this.ctx!
    for (const [mult, vol] of [[1, 0.09], [2.76, 0.03], [5.4, 0.012]] as const) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'sine'
      o.frequency.value = f * mult
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(vol, t + 0.005)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1)
      o.connect(g).connect(this.master!)
      o.start(t)
      o.stop(t + 1.2)
    }
  }

  private bumbo(t: number) {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.setValueAtTime(120, t)
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12)
    g.gain.setValueAtTime(0.35, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
    o.connect(g).connect(this.master!)
    o.start(t)
    o.stop(t + 0.2)
  }

  private chimbal(t: number) {
    const ctx = this.ctx!
    const s = ctx.createBufferSource()
    s.buffer = this.ruido
    const f = ctx.createBiquadFilter()
    f.type = 'highpass'
    f.frequency.value = 7000
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.05, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
    s.connect(f).connect(g).connect(this.master!)
    s.start(t)
    s.stop(t + 0.06)
  }
}

export const retroMusica = new Musica()
