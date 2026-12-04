/** Convite do aluno recém-convertido: o app + a ficha de saúde numa mensagem só.
 *  É o passo 4 do funil (captação → conversa → converter → app com a ficha). */

export function mensagemConviteApp(nomeAluno: string, link: string, comFicha: boolean): string {
  const primeiro = nomeAluno.trim().split(/\s+/)[0] || ''
  const saudacao = primeiro ? `Oi, ${primeiro}!` : 'Oi!'
  const ficha = comFicha
    ? ' Ao abrir, preencha a sua ficha de saúde (uns 3 minutos) — é com ela que eu monto o seu treino.'
    : ''
  return `${saudacao} Aqui está o seu app de treinos: ${link}${ficha}`
}

export function abrirWhatsApp(telefone: string | undefined, texto: string): void {
  const tel = (telefone ?? '').replace(/\D/g, '')
  const telComDDI = !tel || tel.startsWith('55') || tel.length > 11 ? tel : `55${tel}`
  window.open(`https://wa.me/${telComDDI}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener')
}
