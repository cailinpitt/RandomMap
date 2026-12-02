// "Lookalikes": stops whose satellite images look alike, from the features in
// tmp/image-features.json (scripts/image-features.js). Brute-force nearest
// neighbors on a small vector: square-rooted hue/saturation/value histograms
// (Hellinger distance) plus detail and texture.

// Stops this close in the journey are the same walk; skip them as lookalikes.
const SAME_WALK = 6

const vector = (f) => {
  const v = new Float32Array(42)
  for (let i = 0; i < 40; i++) v[i] = Math.sqrt(f.hsv[i])
  v[40] = f.ent / 5
  v[41] = Math.log1p(f.edge) / 5
  return v
}

/** Returns Map(n -> [n, ...]) of the `k` most similar stops for each stop. */
const findLookalikes = (features, k = 6) => {
  const ns = Object.keys(features).map(Number)
  const vecs = ns.map((n) => vector(features[n]))
  const out = new Map()
  for (let a = 0; a < ns.length; a++) {
    const va = vecs[a]
    const best = [] // [dist, n], ascending, length <= k
    for (let b = 0; b < ns.length; b++) {
      if (Math.abs(ns[a] - ns[b]) <= SAME_WALK) continue
      const vb = vecs[b]
      let d = 0
      for (let i = 0; i < 42; i++) {
        const x = va[i] - vb[i]
        d += x * x
        if (best.length === k && d >= best[k - 1][0]) break
      }
      if (best.length === k && d >= best[k - 1][0]) continue
      let j = best.length
      if (j === k) j--
      while (j > 0 && best[j - 1][0] > d) {
        best[j] = best[j - 1]
        j--
      }
      best[j] = [d, ns[b]]
    }
    out.set(ns[a], best.map(([, n]) => n))
  }
  return out
}

module.exports = { findLookalikes }
