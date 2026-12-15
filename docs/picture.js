const SIZE = 128
const LIMIT = 15000

export async function shrink(file) {
  const image = await createImageBitmap(file)
  const side = Math.min(image.width, image.height)
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE })
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
  for (let quality = .86; quality > .2; quality -= .12) {
    const data = canvas.toDataURL('image/jpeg', quality)
    if (data.length <= LIMIT) return data
  }
  throw new Error('too big')
}
