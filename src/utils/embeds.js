'use strict';

/**
 * Pembentuk Embed seragam untuk seluruh respons command.
 */
const { EmbedBuilder } = require('discord.js');

const COLORS = {
  ok: 0x2ecc71,
  error: 0xe74c3c,
  info: 0x3498db,
  warn: 0xf1c40f,
};

function build(color, title, description) {
  const embed = new EmbedBuilder().setColor(color).setTimestamp();
  if (title) embed.setTitle(title);
  if (description) embed.setDescription(description);
  return embed;
}

const okEmbed = (title, description) => build(COLORS.ok, title, description);
const errorEmbed = (title, description) => build(COLORS.error, title, description);
const infoEmbed = (title, description) => build(COLORS.info, title, description);
const warnEmbed = (title, description) => build(COLORS.warn, title, description);

/** Tambah field hanya bila nilainya ada. */
function addField(embed, name, value, inline = false) {
  if (value === null || value === undefined || value === '') return embed;
  embed.addFields({ name, value: String(value), inline });
  return embed;
}

module.exports = { COLORS, okEmbed, errorEmbed, infoEmbed, warnEmbed, addField };
