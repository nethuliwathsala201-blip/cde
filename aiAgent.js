const config = require('../config.json')
const { emitLog } = require('./dashboard')

// Per-user conversation memory: Map<jid, messages[]>
const memory = new Map()

/**
 * Determine if bot should respond to this message
 */
function shouldRespond(msg, body, isGroup, jid) {
  const cfg = config.ai

  if (isGroup && !cfg.respondInGroups) return false
  if (!isGroup && !cfg.respondInDMs) return false

  // In groups, only respond if mentioned (or not groupMentionOnly)
  if (isGroup && cfg.groupMentionOnly) {
    const botJid = msg.key.remoteJid
    const mentionedJids = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
    // Check if bot's number is mentioned
    const botNum = config.bot.ownerNumber.replace(/[^0-9]/g, '')
    const isMentioned = mentionedJids.some(j => j.includes(botNum))
    if (!isMentioned) return false
  }

  return true
}

/**
 * Get memory for a user (create if not exists)
 */
function getMemory(userId) {
  if (!memory.has(userId)) {
    memory.set(userId, [])
  }
  return memory.get(userId)
}

/**
 * Add message to memory, trimming if too long
 */
function addToMemory(userId, role, content) {
  if (!config.ai.memoryEnabled) return
  const msgs = getMemory(userId)
  msgs.push({ role, content })
  const max = config.ai.maxMemoryMessages || 20
  if (msgs.length > max) {
    msgs.splice(0, msgs.length - max)
  }
}

/**
 * Call the appropriate AI provider
 */
async function callAI(messages, systemPrompt) {
  const { provider, model, apiKeys } = config.ai

  if (provider === 'anthropic') {
    return await callAnthropic(messages, systemPrompt, model, apiKeys.anthropic)
  } else if (provider === 'google') {
    return await callGoogle(messages, systemPrompt, model, apiKeys.google)
  } else if (provider === 'openai' || provider === 'deepseek') {
    return await callOpenAI(messages, systemPrompt, model, apiKeys.openai, provider)
  }

  throw new Error(`Unknown provider: ${provider}`)
}

async function callAnthropic(messages, systemPrompt, model, apiKey) {
  const Anthropic = require('@anthropic-ai/sdk')
  const client = new Anthropic({ apiKey })

  const response = await client.messages.create({
    model,
    max_tokens: 1024,
    system: systemPrompt,
    messages
  })

  return response.content[0].text
}

async function callGoogle(messages, systemPrompt, model, apiKey) {
  const { GoogleGenerativeAI } = require('@google/generative-ai')
  const genAI = new GoogleGenerativeAI(apiKey)
  const gemini = genAI.getGenerativeModel({
    model,
    systemInstruction: systemPrompt
  })

  // Convert to Gemini format
  const history = messages.slice(0, -1).map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }]
  }))

  const chat = gemini.startChat({ history })
  const lastMsg = messages[messages.length - 1].content
  const result = await chat.sendMessage(lastMsg)
  return result.response.text()
}

async function callOpenAI(messages, systemPrompt, model, apiKey, provider) {
  const OpenAI = require('openai')

  const baseURL = provider === 'deepseek'
    ? 'https://api.deepseek.com'
    : 'https://api.openai.com/v1'

  const client = new OpenAI({ apiKey, baseURL })

  const fullMessages = [
    { role: 'system', content: systemPrompt },
    ...messages
  ]

  const response = await client.chat.completions.create({
    model,
    messages: fullMessages,
    max_tokens: 1024
  })

  return response.choices[0].message.content
}

/**
 * Main AI handler - called from index.js
 */
async function handleAI(sock, msg, body, sender, isGroup, jid) {
  if (!config.ai.enabled) return
  if (!body || body.length < 2) return
  if (!shouldRespond(msg, body, isGroup, jid)) return

  // Clean body - remove @mention of bot
  const cleanBody = body.replace(/@\d+/g, '').trim()
  if (!cleanBody) return

  try {
    // Build message history
    const userMemory = getMemory(sender)
    const messages = [...userMemory, { role: 'user', content: cleanBody }]

    // Show typing indicator
    await sock.sendPresenceUpdate('composing', jid)

    const response = await callAI(messages, config.ai.systemPrompt)

    // Stop typing
    await sock.sendPresenceUpdate('paused', jid)

    // Save to memory
    addToMemory(sender, 'user', cleanBody)
    addToMemory(sender, 'assistant', response)

    // Send reply
    await sock.sendMessage(jid, {
      text: response,
      quoted: msg
    })

    emitLog('ai', `AI reply to ${sender.split('@')[0]} (${config.ai.model})`)

  } catch (err) {
    await sock.sendPresenceUpdate('paused', jid)
    console.error('AI error:', err.message)
    emitLog('error', `AI error: ${err.message}`)

    await sock.sendMessage(jid, {
      text: '❌ AI error. Please try again later.',
      quoted: msg
    })
  }
}

/**
 * Single AI response without memory (for !ask command)
 */
async function getSingleAIResponse(prompt, sender) {
  try {
    const messages = [{ role: 'user', content: prompt }]
    return await callAI(messages, config.ai.systemPrompt)
  } catch (err) {
    return `❌ AI error: ${err.message}`
  }
}

/**
 * Clear memory for a specific user
 */
function clearMemory(userId) {
  memory.delete(userId)
}

/**
 * Clear all memory
 */
function clearAllMemory() {
  memory.clear()
}

module.exports = { handleAI, getSingleAIResponse, clearMemory, clearAllMemory }
