/*
 * Shrink phone photos before upload.
 *
 * A phone camera makes 12 to 50 megapixel photos of 4 to 15 MB. The server
 * reads pages at about 1600 px on the long side anyway, so sending the full
 * photo only wastes time: on a slow mobile connection a 6 MB upload takes
 * minutes and times out. A 2400 px JPEG keeps every detail the OCR uses and
 * is usually under 1 MB. Rotation from the camera's EXIF tag is applied to the
 * pixels, so the page arrives the right way up.
 */

const MAX_SIDE = 2400
const QUALITY = 0.85
const LEAVE_ALONE_BYTES = 1.5 * 1024 * 1024

async function decode(file) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      // Fall through to <img>, which also understands formats like HEIC on Safari.
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

const baseName = (name) => (name || 'photo').replace(/\.[^.]+$/, '') || 'photo'

/** Return a smaller JPEG for large photos; any other file comes back unchanged. */
export async function prepareImage(file) {
  if (!file || !file.type.startsWith('image/')) return file
  const isCommonFormat = /^image\/(jpeg|png)$/.test(file.type)
  if (isCommonFormat && file.size <= LEAVE_ALONE_BYTES) return file

  let image
  try {
    image = await decode(file)
  } catch {
    return file // the server gets the original and reports anything it cannot read
  }
  const width = image.width
  const height = image.height
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff' // transparent PNG areas become white, not black
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close?.()

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
  if (!blob || (isCommonFormat && blob.size >= file.size)) return file
  return new File([blob], `${baseName(file.name)}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
}
