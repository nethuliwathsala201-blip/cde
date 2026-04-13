const config = require('../config.json')
const { emitLog } = require('./dashboard')

/**
 * Sleep helper
 */
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Broadcast a message to multiple groups
 */
async function broadcastMessage(sock, text, targetGroups) {
  const delay = config.broadcast.delayBetweenMessages || 5000
  let success = 0
  let failed = 0

  for (const groupJid of targetGroups) {
    try {
      await sock.sendMessage(groupJid, { text })
      success++
      emitLog('broadcast', `Broadcast sent to ${groupJid}`)
    } catch (err) {
      failed++
      emitLog('error', `Broadcast failed to ${groupJid}: ${err.message}`)
    }

    // Delay between messages to avoid spam detection
    if (targetGroups.indexOf(groupJid) < targetGroups.length - 1) {
      await sleep(delay)
    }
  }

  return { success, failed, total: targetGroups.length }
}

/**
 * Broadcast with image
 */
async function broadcastImage(sock, imageBuffer, caption, targetGroups) {
  const delay = config.broadcast.delayBetweenMessages || 5000
  let success = 0
  let failed = 0

  for (const groupJid of targetGroups) {
    try {
      await sock.sendMessage(groupJid, {
        image: imageBuffer,
        caption
      })
      success++
      emitLog('broadcast', `Image broadcast sent to ${groupJid}`)
    } catch (err) {
      failed++
      emitLog('error', `Image broadcast failed to ${groupJid}: ${err.message}`)
    }
    if (targetGroups.indexOf(groupJid) < targetGroups.length - 1) {
      await sleep(delay)
    }
  }

  return { success, failed, total: targetGroups.length }
}

module.exports = { broadcastMessage, broadcastImage }
