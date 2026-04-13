const config = require('../config.json')
const { emitLog } = require('./dashboard')

// Regex patterns for link detection
const PATTERNS = {
  waInvite: /(?:https?:\/\/)?(?:www\.)?wa\.me\/(?:join\/)?[\w-]+/gi,
  chatWa: /(?:https?:\/\/)?chat\.whatsapp\.com\/[\w-]+/gi,
  allUrls: /https?:\/\/(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)/gi
}

// Track warned users (jid -> timestamp)
const warnedUsers = new Map()

/**
 * Handle link detection and deletion
 * @returns {boolean} true if message was deleted
 */
async function handleLinkDelete(sock, msg, body, sender, isOwner) {
  const cfg = config.groups.linkDelete
  if (!cfg.enabled) return false

  // Check if sender is owner - never touch owner messages
  if (isOwner) return false

  // Check if sender is group admin (exempt admins option)
  if (cfg.exemptAdmins) {
    try {
      const groupMeta = await sock.groupMetadata(msg.key.remoteJid)
      const admins = groupMeta.participants
        .filter(p => p.admin === 'admin' || p.admin === 'superadmin')
        .map(p => p.id)
      if (admins.includes(sender)) return false
    } catch (e) {
      // If we can't get metadata, proceed anyway
    }
  }

  const detectedLinks = []

  if (cfg.deleteWaLinks) {
    const waMatches = body.match(PATTERNS.waInvite) || []
    detectedLinks.push(...waMatches)
  }

  if (cfg.deleteChatLinks) {
    const chatMatches = body.match(PATTERNS.chatWa) || []
    detectedLinks.push(...chatMatches)
  }

  if (cfg.deleteAllUrls) {
    const urlMatches = body.match(PATTERNS.allUrls) || []
    detectedLinks.push(...urlMatches)
  }

  if (detectedLinks.length === 0) return false

  try {
    // Delete the message
    await sock.sendMessage(msg.key.remoteJid, {
      delete: msg.key
    })

    emitLog('linkdel', `Deleted link from ${sender.split('@')[0]} in ${msg.key.remoteJid}`)

    // Send warning if enabled
    if (cfg.warnBeforeDelete) {
      const senderNum = sender.split('@')[0]
      const now = Date.now()
      const lastWarn = warnedUsers.get(sender) || 0

      // Only warn once per 60 seconds per user
      if (now - lastWarn > 60000) {
        warnedUsers.set(sender, now)
        await sock.sendMessage(msg.key.remoteJid, {
          text: cfg.warnMessage,
          mentions: [sender]
        })
      }
    }

    return true
  } catch (err) {
    emitLog('error', `Link delete failed in ${msg.key.remoteJid}: ${err.message}`)
    // We're probably not admin
    return false
  }
}

module.exports = { handleLinkDelete }
