// Zoom-in video: from orbit down to the stop. Only one Static Maps image per
// zoom level is fetched; the frames in between are made by cropping into the
// previous level, so the zoom looks continuous.

const { execFile } = require('child_process')
const { promisify } = require('util')
const path = require('path')
const fs = require('fs-extra')
const sharp = require('sharp')
const config = require('./config')
const { fetchMap } = require('./google')

const run = promisify(execFile)

const hasFfmpeg = async () => {
  try {
    await run('ffmpeg', ['-version'])
    return true
  } catch {
    return false
  }
}

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)

/** Returns { buffer, width, height } of an mp4. */
const buildZoomVideo = async ({ lat, lon, zoom, workDir }) => {
  const frameDir = path.join(workDir, 'frames')
  fs.removeSync(frameDir)
  fs.ensureDirSync(frameDir)

  const out = config.VIDEO_SIZE
  const levels = []
  for (let z = config.VIDEO_START_ZOOM; z <= zoom; z++) {
    const buf = await fetchMap({ lat, lon, zoom: z, maptype: 'satellite' })
    const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    levels.push({ data, info })
  }

  let frame = 0
  const writeFrame = async ({ data, info }, scale) => {
    // `scale` 1..2: how far toward the next zoom level we are.
    const size = Math.round(info.width / scale)
    const offset = Math.round((info.width - size) / 2)
    await sharp(data, { raw: info })
      .extract({ left: offset, top: offset, width: size, height: size })
      .resize(out, out)
      .jpeg({ quality: 90 })
      .toFile(path.join(frameDir, `f${String(frame++).padStart(5, '0')}.jpg`))
  }

  const steps = config.VIDEO_FRAMES_PER_LEVEL
  for (let i = 0; i < levels.length - 1; i++) {
    for (let s = 0; s < steps; s++) {
      // Ease the very first and last levels so the move starts and lands gently.
      let t = s / steps
      if (i === 0) t = easeInOut(t / 2) * 2
      if (i === levels.length - 2) t = easeInOut(0.5 + t / 2) * 2 - 1
      await writeFrame(levels[i], 2 ** t)
    }
  }
  const last = levels[levels.length - 1]
  for (let s = 0; s < config.VIDEO_FPS * config.VIDEO_HOLD_SECONDS; s++) await writeFrame(last, 1)

  const mp4 = path.join(workDir, 'zoom.mp4')
  await run('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-framerate', String(config.VIDEO_FPS),
    '-i', path.join(frameDir, 'f%05d.jpg'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23',
    '-movflags', '+faststart',
    mp4,
  ])
  fs.removeSync(frameDir)
  return { buffer: fs.readFileSync(mp4), width: out, height: out }
}

module.exports = { buildZoomVideo, hasFfmpeg }
