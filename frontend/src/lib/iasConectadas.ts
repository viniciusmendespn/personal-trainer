export interface IasConectadas {
  chatgpt: boolean
  muse: boolean
}

/** O nome vem do próprio aplicativo no registro; o Muse pode se apresentar como "Muse" ou "Meta". */
export function iasConectadas(conexoes: { client_name: string }[]): IasConectadas {
  return {
    chatgpt: conexoes.some((c) => /chatgpt|openai/i.test(c.client_name)),
    muse: conexoes.some((c) => /\b(muse|meta)\b/i.test(c.client_name)),
  }
}

export function textoConvite({ chatgpt, muse }: IasConectadas): { titulo: string; botao: string } {
  if (chatgpt && !muse) return { titulo: 'Agora conecte também o Muse', botao: 'Conectar o Muse' }
  if (muse && !chatgpt) return { titulo: 'Agora conecte também o ChatGPT', botao: 'Conectar o ChatGPT' }
  return { titulo: 'Acompanhe seus alunos pelo ChatGPT e pelo Muse', botao: 'Conectar agora' }
}
