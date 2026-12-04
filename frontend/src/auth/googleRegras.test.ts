import { describe, expect, it } from 'vitest'
import { ehErroDeVinculo, mensagemDoGoogle, navegadorEmbutido } from './googleRegras'
import { destinoSeguro } from './destino'

describe('navegadorEmbutido', () => {
  it('reconhece os apps em que o Google recusa o login', () => {
    const embutidos = [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.3.18.104',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.43.109]',
      'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.102 Mobile Safari/537.36',
      'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 musical_ly_2023',
    ]
    for (const ua of embutidos) expect(navegadorEmbutido(ua), ua).toBe(true)
  })

  it('deixa passar os navegadores de verdade', () => {
    const navegadores = [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    ]
    for (const ua of navegadores) expect(navegadorEmbutido(ua), ua).toBe(false)
  })
})

describe('erro do retorno do Google', () => {
  const vinculo = 'PreSignUp failed with error Already found an entry for username google_1122334455.'

  it('reconhece o erro de primeira entrada depois do vínculo', () => {
    expect(ehErroDeVinculo(vinculo)).toBe(true)
    expect(ehErroDeVinculo('PreSignUp failed with error O e-mail da sua conta Google não está verificado.')).toBe(false)
    expect(ehErroDeVinculo(undefined)).toBe(false)
  })

  it('mostra a frase do trigger sem o prefixo técnico', () => {
    expect(mensagemDoGoogle('PreSignUp failed with error O e-mail da sua conta Google não está verificado. ')).toBe(
      'O e-mail da sua conta Google não está verificado.',
    )
  })

  it('nunca mostra o texto cru do Cognito', () => {
    for (const d of [vinculo, 'invalid_request', '', null]) {
      const m = mensagemDoGoogle(d)
      expect(m).not.toMatch(/PreSignUp|google_|invalid_request/)
      expect(m.length).toBeGreaterThan(10)
    }
  })
})

describe('destinoSeguro', () => {
  it('aceita caminho interno do portal', () => {
    expect(destinoSeguro('/oauth/consent?req=abc')).toBe('/oauth/consent?req=abc')
    expect(destinoSeguro('/alunos/123')).toBe('/alunos/123')
  })
  it('recusa outro host, barra invertida e as telas de login', () => {
    for (const ruim of ['//evil.com', 'https://evil.com', '/\\evil.com', '/login', '/signup', '/auth/google', '', null, undefined]) {
      expect(destinoSeguro(ruim)).toBe('/dashboard')
    }
  })
})
