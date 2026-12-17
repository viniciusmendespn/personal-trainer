import { downloadBlob, shareBlob } from './shareStory'
import type { TreinoPdf } from './treinoPdf'

/** Gera e entrega o PDF do treino (app do aluno e portal). Devolve true quando baixou direto, para
 * o chamador avisar; na folha de compartilhamento o próprio sistema já dá o retorno. */
export async function baixarTreinoPdf(dados: TreinoPdf): Promise<boolean> {
  const { gerarTreinoPdf, nomeArquivoTreino } = await import('./treinoPdf')
  const blob = gerarTreinoPdf(dados)
  const arquivo = nomeArquivoTreino([dados.nome, dados.alunoNome].filter(Boolean).join(' '))
  // No iPhone com o app instalado, o download abre o PDF sem botão de voltar; a folha de
  // compartilhamento oferece "Salvar em Arquivos" e mantém o app aberto.
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    const res = await shareBlob(blob, arquivo, dados.nome)
    if (res !== 'unsupported') return false
  }
  downloadBlob(blob, arquivo)
  return true
}
