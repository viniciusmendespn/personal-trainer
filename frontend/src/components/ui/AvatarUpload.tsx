import { useRef, useState } from 'react'
import { Camera, Loader2 } from 'lucide-react'
import { Avatar } from './Avatar'
import axios from 'axios'
import { prepareMediaForUpload, MEDIA_CACHE_CONTROL } from '../../utils/media'

type GetUploadUrl = (filename: string, contentType: string) => Promise<{ upload_url: string; s3_key: string }>

/** Comprime e envia a foto ao S3. Devolve a chave, que o chamador ainda precisa gravar no perfil. */
export async function enviarFotoPerfil(file: File, getUploadUrl: GetUploadUrl): Promise<string> {
  const prepared = await prepareMediaForUpload(file)
  const { upload_url, s3_key } = await getUploadUrl(prepared.name, prepared.type)
  await axios.put(upload_url, prepared, { headers: { 'Content-Type': prepared.type, 'Cache-Control': MEDIA_CACHE_CONTROL } })
  return s3_key
}

interface AvatarUploadProps {
  name: string
  currentUrl?: string | null
  size?: 'sm' | 'md' | 'lg'
  getUploadUrl?: GetUploadUrl
  onSuccess?: (s3Key: string) => void
  /** Só escolhe o arquivo, sem enviar — para quando o dono da foto ainda não existe (cadastro). */
  onPick?: (file: File) => void
  onError?: (err: unknown) => void
}

export function AvatarUpload({ name, currentUrl, size = 'lg', getUploadUrl, onSuccess, onPick, onError }: AvatarUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  async function handleFile(file: File) {
    if (onPick) { onPick(file); return }
    if (!getUploadUrl) return
    const localPreview = URL.createObjectURL(file)
    setPreview(localPreview)
    setUploading(true)
    try {
      const s3Key = await enviarFotoPerfil(file, getUploadUrl)
      onSuccess?.(s3Key)
    } catch (err) {
      setPreview(null)
      onError?.(err)
    } finally {
      setUploading(false)
    }
  }

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) handleFile(file)
  }

  const displayUrl = preview ?? currentUrl

  return (
    <div className="relative inline-block shrink-0">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
        aria-label={displayUrl ? 'Trocar foto' : 'Adicionar foto'}
        className="relative block rounded-full cursor-pointer"
      >
        {/* key: o Avatar guarda "a imagem falhou"; sem remontar, a foto nova não apareceria */}
        <Avatar key={displayUrl ?? ''} name={name} imageUrl={displayUrl} size={size} />
        {/* Selo sempre visível: no celular não existe hover para revelar que dá para trocar */}
        <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center bg-accent text-white border-2 border-surface">
          {uploading ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} />}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onChange}
        disabled={uploading}
      />
    </div>
  )
}
