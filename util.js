const fs = require('fs-extra')

/**
 * Remove directory
 * @param String assetDirectory path to the directory to remove
 */
const cleanup = (assetDirectory) => fs.removeSync(assetDirectory)

/**
 * Generate random integer in range [min, max]
 */
const getRandomIntInRange = (min, max) =>
  Math.floor(Math.random() * (max - min + 1)) + min

/**
 * Sleep for a number of milliseconds. Must be awaited.
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

module.exports = {
  cleanup,
  getRandomIntInRange,
  sleep,
}
