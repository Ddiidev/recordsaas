import fsSync from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'

type ByteRange = {
  start: number
  end: number
}

const getMediaContentType = (filePath: string): string => {
  const extension = path.extname(filePath).toLowerCase()
  switch (extension) {
    case '.mp4':
      return 'video/mp4'
    case '.webm':
      return 'video/webm'
    case '.mov':
      return 'video/quicktime'
    case '.aac':
      return 'audio/aac'
    case '.mp3':
      return 'audio/mpeg'
    case '.wav':
      return 'audio/wav'
    case '.json':
      return 'application/json'
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    default:
      return 'application/octet-stream'
  }
}

const parseByteRange = (rangeHeader: string | null, fileSize: number): ByteRange | null => {
  if (!rangeHeader) return null

  const match = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/)
  if (!match) return null

  const [, rawStart, rawEnd] = match
  if (!rawStart && !rawEnd) return null

  if (!rawStart) {
    const suffixLength = Number(rawEnd)
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null
    return {
      start: Math.max(0, fileSize - suffixLength),
      end: fileSize - 1,
    }
  }

  const start = Number(rawStart)
  const end = rawEnd ? Number(rawEnd) : fileSize - 1
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= fileSize) {
    return null
  }

  return {
    start,
    end: Math.min(end, fileSize - 1),
  }
}

export const createMediaFileResponse = (request: Request, filePath: string): Response => {
  const stat = fsSync.statSync(filePath)
  const fileSize = stat.size
  const contentType = getMediaContentType(filePath)
  const range = parseByteRange(request.headers.get('range'), fileSize)

  if (request.headers.has('range') && !range) {
    return new Response(null, {
      status: 416,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range',
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes */${fileSize}`,
      },
    })
  }

  const start = range?.start ?? 0
  const end = range?.end ?? Math.max(0, fileSize - 1)
  const contentLength = Math.max(0, end - start + 1)
  const body =
    request.method === 'HEAD'
      ? null
      : (Readable.toWeb(fsSync.createReadStream(filePath, { start, end })) as ReadableStream<Uint8Array>)

  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(contentLength),
    'Content-Type': contentType,
  }

  if (range) {
    headers['Content-Range'] = `bytes ${start}-${end}/${fileSize}`
  }

  return new Response(body, {
    status: range ? 206 : 200,
    headers,
  })
}
