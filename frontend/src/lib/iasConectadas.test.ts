import { describe, expect, it } from 'vitest'
import { iasConectadas, textoConvite } from './iasConectadas'

const nomes = (...n: string[]) => n.map((client_name) => ({ client_name }))

describe('convite para conectar ChatGPT e Muse', () => {
  it('reconhece cada aplicativo pelo nome', () => {
    expect(iasConectadas([])).toEqual({ chatgpt: false, muse: false })
    expect(iasConectadas(nomes('ChatGPT', 'Claude'))).toEqual({ chatgpt: true, muse: false })
    expect(iasConectadas(nomes('Muse', 'Claude'))).toEqual({ chatgpt: false, muse: true })
    expect(iasConectadas(nomes('Metabase'))).toEqual({ chatgpt: false, muse: false })
  })

  it('pede só o que falta', () => {
    expect(textoConvite({ chatgpt: true, muse: false }).botao).toBe('Conectar o Muse')
    expect(textoConvite({ chatgpt: false, muse: true }).botao).toBe('Conectar o ChatGPT')
    expect(textoConvite({ chatgpt: false, muse: false }).botao).toBe('Conectar agora')
  })
})
