export function mimeTypeFromFilename(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'png':
    default:
      return 'image/png'
  }
}

export function isSupportedImageFilename(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase()
  return ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp'
}

export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const bufferCopy = new Uint8Array(bytes.byteLength)
    bufferCopy.set(bytes)
    const blob = new Blob([bufferCopy], { type: mimeType })
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Failed to encode image data URL'))
      }
    }
    reader.onerror = () => reject(reader.error || new Error('FileReader error'))
    reader.readAsDataURL(blob)
  })
}

export function getImageDimensionsFromBytes(
  bytes: Uint8Array,
  mimeType: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const bufferCopy = new Uint8Array(bytes.byteLength)
    bufferCopy.set(bytes)
    const blob = new Blob([bufferCopy], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      const width = img.naturalWidth || 1920
      const height = img.naturalHeight || 1080
      URL.revokeObjectURL(url)
      resolve({ width, height })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Failed to decode image dimensions'))
    }
    img.src = url
  })
}

export async function rgbaToPngBytes(
  rgba: Uint8Array,
  width: number,
  height: number
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context')
  }

  const clamped = new Uint8ClampedArray(rgba.byteLength)
  clamped.set(rgba)
  const imageData = new ImageData(clamped, width, height)
  ctx.putImageData(imageData, 0, 0)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b)
      else reject(new Error('Failed to encode PNG from RGBA buffer'))
    }, 'image/png')
  })

  return new Uint8Array(await blob.arrayBuffer())
}

export async function rotateImageDataUrl(
  dataUrl: string,
  rotationDeg: 0 | 90 | 180 | 270
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Failed to decode base image for rotation'))
    image.src = dataUrl
  })

  const srcW = img.naturalWidth || 1920
  const srcH = img.naturalHeight || 1080
  if (rotationDeg === 0) {
    return { dataUrl, width: srcW, height: srcH }
  }

  const swap = rotationDeg === 90 || rotationDeg === 270
  const outW = swap ? srcH : srcW
  const outH = swap ? srcW : srcH

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for image rotation')
  }

  ctx.translate(outW / 2, outH / 2)
  ctx.rotate((rotationDeg * Math.PI) / 180)
  ctx.drawImage(img, -srcW / 2, -srcH / 2)

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: outW,
    height: outH,
  }
}
