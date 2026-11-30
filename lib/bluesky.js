// Everything that touches Bluesky. In dry-run mode nothing is sent: calls are
// logged and fake blobs returned, so the rest of the pipeline still runs.

const { AtpAgent } = require('@atproto/api')
const { bluesky } = require('../keys.js')
const { sleep } = require('../util')

const VIDEO_SERVICE = 'https://video.bsky.app'

const createClient = ({ dryRun }) => {
  const agent = new AtpAgent({ service: bluesky.service })

  const login = async () => {
    if (dryRun) return
    await agent.login(bluesky)
  }

  const uploadBlob = async (buffer, encoding) => {
    if (dryRun) return { dryRun: true, size: buffer.length, encoding }
    const { data } = await agent.uploadBlob(buffer, { encoding })
    return data.blob
  }

  const post = async ({ text, facets, embed, reply }) => {
    if (dryRun) {
      console.log(`\n--- DRY RUN: ${reply ? `reply to ${reply.parent.uri}` : 'post'} ---\n` + text + '\n---')
      console.log('facets:', JSON.stringify(facets))
      console.log('embed:', embed.$type, JSON.stringify(embed, (k, v) => (k === 'image' || k === 'video' ? '[blob]' : v)))
      return { uri: `at://dry-run/${reply ? 'reply' : 'post'}-${Date.now()}`, cid: 'dry-run' }
    }
    return agent.post({
      text,
      facets,
      embed,
      ...(reply && { reply }),
      createdAt: new Date().toISOString(),
    })
  }

  const imagesEmbed = async (images) => ({
    $type: 'app.bsky.embed.images',
    images: await Promise.all(
      images.map(async ({ buffer, alt, width, height }) => ({
        image: await uploadBlob(buffer, 'image/jpeg'),
        alt,
        aspectRatio: { width, height },
      }))
    ),
  })

  /**
   * Upload an mp4 through Bluesky's video service and wait for processing.
   * Returns an app.bsky.embed.video embed. Throws on failure so the caller
   * can fall back to images.
   */
  const videoEmbed = async ({ buffer, alt, width, height }) => {
    const embed = (video) => ({
      $type: 'app.bsky.embed.video',
      video,
      alt,
      aspectRatio: { width, height },
    })
    if (dryRun) return embed({ dryRun: true, size: buffer.length })

    const { data: auth } = await agent.com.atproto.server.getServiceAuth({
      aud: `did:web:${agent.dispatchUrl.host}`,
      lxm: 'com.atproto.repo.uploadBlob',
      exp: Math.floor(Date.now() / 1000) + 60 * 30,
    })

    const uploadUrl = new URL(`${VIDEO_SERVICE}/xrpc/app.bsky.video.uploadVideo`)
    uploadUrl.searchParams.set('did', agent.assertDid)
    uploadUrl.searchParams.set('name', `zoom-${Date.now()}.mp4`)

    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'video/mp4',
        'Content-Length': String(buffer.length),
      },
      body: buffer,
    })
    const body = await res.json().catch(() => ({}))
    const job = body.jobStatus || body
    if (job.blob) return embed(job.blob)
    if (!job.jobId) throw new Error(`Video upload failed: HTTP ${res.status} ${body.error || ''} ${body.message || ''}`)

    const videoAgent = new AtpAgent({ service: VIDEO_SERVICE })
    const deadline = Date.now() + 5 * 60 * 1000
    while (Date.now() < deadline) {
      await sleep(2000)
      const { data } = await videoAgent.app.bsky.video.getJobStatus({ jobId: job.jobId })
      const s = data.jobStatus
      if (s.blob) return embed(s.blob)
      if (s.state === 'JOB_STATE_FAILED') throw new Error(`Video processing failed: ${s.error || s.message}`)
    }
    throw new Error('Video processing timed out')
  }

  /** Merge fields into the profile record, uploading any image buffers. */
  const updateProfile = async ({ avatar, banner, description }) => {
    if (dryRun) {
      console.log('\n--- DRY RUN: profile ---')
      if (description) console.log(description)
      console.log(`avatar: ${avatar ? 'yes' : 'no'}, banner: ${banner ? 'yes' : 'no'}\n---`)
      return
    }
    const { data: existing } = await agent.com.atproto.repo.getRecord({
      repo: agent.assertDid,
      collection: 'app.bsky.actor.profile',
      rkey: 'self',
    })
    const record = { ...(existing.value || {}) }
    if (avatar) record.avatar = await uploadBlob(avatar, 'image/jpeg')
    if (banner) record.banner = await uploadBlob(banner, 'image/jpeg')
    if (description) record.description = description

    await agent.com.atproto.repo.putRecord({
      repo: agent.assertDid,
      collection: 'app.bsky.actor.profile',
      rkey: 'self',
      record,
    })
  }

  return { agent, imagesEmbed, login, post, updateProfile, videoEmbed }
}

module.exports = { createClient }
