/**
 * Trilha da retrospectiva, sintetizada na hora com Web Audio: nenhum arquivo para baixar e
 * nenhuma licença de música.
 *
 * "Anthem" de fim de ano em 124 bpm, progressão vi–IV–I–V (Am F C G):
 * - intro (4 compassos): pad, arpejo "pluck" e chimbal, com um riser no fim;
 * - depois o "drop" em loop: bumbo reto com sidechain no pad, palmas, baixo saltitante e o
 *   gancho da melodia num supersaw, tudo com reverb.
 *
 * `iniciar()` precisa ser chamado DENTRO do handler do toque (iOS só libera o áudio ali).
 */

const BPM = 124
const SEMI = 60 / BPM / 4            // semicolcheia
const CHAVE_MUDO = 'retro-musica-mudo'
const VOLUME = 0.42
const INTRO_COMPASSOS = 4

// Am, F, C, G — um compasso (16 semicolcheias) cada.
const ACORDES = [
  [57, 60, 64, 69],
  [53, 57, 60, 65],
  [55, 60, 64, 67],
  [55, 59, 62, 67],
]
const RAIZ = [33, 29, 36, 31]
// Gancho em colcheias (2 semicolcheias cada), 4 compassos; null = pausa.
const GANCHO: (number | null)[] = [
  76, null, 76, 79, null, 76, 74, 72,
  77, null, 76, null, 72, null, null, 69,
  72, null, 76, 79, null, 84, null, 83,
  79, null, 74, null, 79, 81, 79, null,
]

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

class Musica {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private reverb: ConvolverNode | null = null
  private padBus: GainNode | null = null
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

    if (!this.ruido) {
      this.ruido = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
      const d = this.ruido.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    }

    this.master = ctx.createGain()
    this.master.gain.value = 0
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 4
    this.master.connect(comp).connect(ctx.destination)
    this.master.gain.linearRampToValueAtTime(this.mudo ? 0 : VOLUME, ctx.currentTime + 1)

    // Reverb: resposta ao impulso gerada (ruído com decaimento) — dá espaço sem arquivo.
    this.reverb = ctx.createConvolver()
    const len = ctx.sampleRate * 2.2
    const ir = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c)
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3)
    }
    this.reverb.buffer = ir
    const retorno = ctx.createGain()
    retorno.gain.value = 0.35
    this.reverb.connect(retorno).connect(this.master)

    // Barramento do pad: o bumbo "abaixa" ele a cada batida (sidechain).
    this.padBus = ctx.createGain()
    this.padBus.connect(this.master)
    this.padBus.connect(this.reverb)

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
      this.master.gain.linearRampToValueAtTime(this.mudo ? 0 : VOLUME, t + 0.3)
    }
    return this.mudo
  }

  private agendar() {
    const ctx = this.ctx!
    while (this.proximo < ctx.currentTime + 0.12) {
      this.tocarPasso(this.passo, this.proximo)
      this.passo++
      this.proximo += SEMI
    }
  }

  private tocarPasso(p: number, t: number) {
    const compasso = Math.floor(p / 16)
    const s = p % 16
    const intro = compasso < INTRO_COMPASSOS
    const i = compasso % 4
    const acorde = ACORDES[i]

    if (s === 0) this.pad(acorde, t, SEMI * 16)
    // arpejo pluck em semicolcheias
    const ordem = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 3, 2, 1]
    this.pluck(hz(acorde[ordem[s]] + 12), t, intro ? 0.05 : 0.035)
    // chimbal
    if (s % 2 === 0 || !intro) this.chimbal(t, s % 4 === 2 ? 0.07 : 0.025, s % 4 === 2 ? 0.12 : 0.04)

    if (intro) {
      if (compasso === INTRO_COMPASSOS - 1 && s === 0) this.riser(t, SEMI * 16)
      return
    }
    if (compasso === INTRO_COMPASSOS && s === 0) this.prato(t)
    if (s % 4 === 0) { this.bumbo(t); this.sidechain(t) }
    if (s === 4 || s === 12) this.palma(t)
    // baixo no contratempo, com oitava no fim do compasso
    if (s % 4 === 2) this.baixo(hz(RAIZ[i] + (s === 14 ? 12 : 0)), t)
    // gancho
    if (s % 2 === 0) {
      const m = GANCHO[(i * 8) + s / 2]
      if (m !== null) this.lead(hz(m), t, SEMI * 2.4)
    }
  }

  private env(g: GainNode, t: number, pico: number, ataque: number, dur: number) {
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(pico, t + ataque)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  }

  private pad(notas: number[], t: number, dur: number) {
    const ctx = this.ctx!
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = 1800
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.03, t + 0.15)
    g.gain.setValueAtTime(0.03, t + dur - 0.1)
    g.gain.linearRampToValueAtTime(0, t + dur)
    f.connect(g).connect(this.padBus!)
    for (const n of notas) {
      for (const det of [-10, 0, 10]) {
        const o = ctx.createOscillator()
        o.type = 'sawtooth'
        o.frequency.value = hz(n)
        o.detune.value = det
        o.connect(f)
        o.start(t)
        o.stop(t + dur + 0.05)
      }
    }
  }

  private sidechain(t: number) {
    const g = this.padBus!.gain
    g.setValueAtTime(0.25, t)
    g.linearRampToValueAtTime(1, t + SEMI * 3)
  }

  private pluck(f: number, t: number, vol: number) {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.value = f
    const filtro = ctx.createBiquadFilter()
    filtro.type = 'lowpass'
    filtro.Q.value = 4
    filtro.frequency.setValueAtTime(4000, t)
    filtro.frequency.exponentialRampToValueAtTime(400, t + 0.15)
    const g = ctx.createGain()
    this.env(g, t, vol, 0.003, 0.22)
    o.connect(filtro).connect(g)
    g.connect(this.master!)
    g.connect(this.reverb!)
    o.start(t)
    o.stop(t + 0.25)
  }

  private lead(f: number, t: number, dur: number) {
    const ctx = this.ctx!
    const filtro = ctx.createBiquadFilter()
    filtro.type = 'lowpass'
    filtro.frequency.setValueAtTime(5000, t)
    filtro.frequency.exponentialRampToValueAtTime(2200, t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.06, t + 0.01)
    g.gain.setValueAtTime(0.06, t + dur * 0.7)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08)
    filtro.connect(g)
    g.connect(this.master!)
    g.connect(this.reverb!)
    for (const det of [-14, -5, 5, 14]) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = f
      o.detune.value = det
      o.connect(filtro)
      o.start(t)
      o.stop(t + dur + 0.1)
    }
    // oitava abaixo, quadrada, dá corpo
    const sub = ctx.createOscillator()
    sub.type = 'square'
    sub.frequency.value = f / 2
    const gs = ctx.createGain()
    gs.gain.value = 0.25
    sub.connect(gs).connect(filtro)
    sub.start(t)
    sub.stop(t + dur + 0.1)
  }

  private baixo(f: number, t: number) {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.value = f
    const filtro = ctx.createBiquadFilter()
    filtro.type = 'lowpass'
    filtro.frequency.setValueAtTime(900, t)
    filtro.frequency.exponentialRampToValueAtTime(200, t + SEMI * 1.8)
    const g = ctx.createGain()
    this.env(g, t, 0.22, 0.005, SEMI * 1.9)
    const sub = ctx.createOscillator()
    sub.type = 'sine'
    sub.frequency.value = f
    o.connect(filtro).connect(g)
    sub.connect(g)
    g.connect(this.master!)
    o.start(t); sub.start(t)
    o.stop(t + SEMI * 2); sub.stop(t + SEMI * 2)
  }

  private bumbo(t: number) {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.setValueAtTime(150, t)
    o.frequency.exponentialRampToValueAtTime(42, t + 0.1)
    g.gain.setValueAtTime(0.9, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28)
    o.connect(g).connect(this.master!)
    o.start(t)
    o.stop(t + 0.3)
  }

  private ruidoFiltrado(t: number, tipo: BiquadFilterType, freq: number, vol: number, dur: number, reverb = false) {
    const ctx = this.ctx!
    const s = ctx.createBufferSource()
    s.buffer = this.ruido
    const f = ctx.createBiquadFilter()
    f.type = tipo
    f.frequency.value = freq
    const g = ctx.createGain()
    this.env(g, t, vol, 0.002, dur)
    s.connect(f).connect(g)
    g.connect(this.master!)
    if (reverb) g.connect(this.reverb!)
    s.start(t, Math.random())
    s.stop(t + dur + 0.02)
  }

  private chimbal(t: number, vol: number, dur: number) {
    this.ruidoFiltrado(t, 'highpass', 8000, vol, dur)
  }

  private palma(t: number) {
    // três estalos bem juntos imitam a palma
    for (const d of [0, 0.012, 0.024]) this.ruidoFiltrado(t + d, 'bandpass', 1500, 0.28, 0.09, true)
  }

  private prato(t: number) {
    this.ruidoFiltrado(t, 'highpass', 5000, 0.12, 1.6, true)
  }

  private riser(t: number, dur: number) {
    const ctx = this.ctx!
    const s = ctx.createBufferSource()
    s.buffer = this.ruido
    s.loop = true
    const f = ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.Q.value = 2
    f.frequency.setValueAtTime(400, t)
    f.frequency.exponentialRampToValueAtTime(9000, t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.12, t + dur)
    g.gain.linearRampToValueAtTime(0, t + dur + 0.02)
    s.connect(f).connect(g)
    g.connect(this.master!)
    g.connect(this.reverb!)
    s.start(t)
    s.stop(t + dur + 0.05)
  }
}

export const retroMusica = new Musica()
