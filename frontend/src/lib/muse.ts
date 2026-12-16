/**
 * Muse, o assistente pessoal da Meta. Não há link que já leve a instrução pronta: o portal
 * copia o texto, abre o Muse e o personal cola na conversa. Lá, conector próprio se cria
 * pedindo no chat.
 */
export const MUSE_URL = 'https://muse.ai/'

/** Espelho de `CLIENTES_FIXOS` em `backend/app/services/mcp_service.py`: às vezes o Muse exige um ID pronto. */
export const MUSE_CLIENT_ID = 'muse'

export const MCP_URL_PADRAO = 'https://mcp.coachpilot.com.br/mcp'

export function instrucaoConectarMuse(serverUrl: string): string {
  return [
    'Crie um conector personalizado para o CoachPilot e conecte a ele.',
    '',
    'Nome: CoachPilot',
    'Descrição: meu sistema de personal trainer. Permite consultar alunos, treinos, sessões executadas, cargas, relatos de dor, avaliações e agenda, e atualizar o treino de um aluno por vez.',
    'Tipo: servidor MCP remoto (Streamable HTTP)',
    `Endereço: ${serverUrl}`,
    'Autenticação: OAuth com PKCE (S256), cliente público, sem chave de API e sem client secret',
    `ID do cliente (client_id): ${MUSE_CLIENT_ID}`,
    'Escopos: read treinos:write',
    '',
    'O ID do cliente já está pronto: use esse, deixe preenchido e não peça outro para mim. Me mostre o botão Conectar para eu entrar na minha conta e autorizar. Depois, liste as ferramentas disponíveis, chame resumo_carteira e deixe a conexão salva para as próximas conversas. Antes de alterar qualquer treino, me mostre a proposta e espere o meu sim.',
  ].join('\n')
}
