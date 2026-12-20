'use strict';

/**
 * /voicestatus channel:<voice> text:<teks>
 * Mengatur Voice Channel Status lewat endpoint Discord
 * PUT /channels/{id}/voice-status — bukan mengganti nama channel.
 * Hanya boleh bila voice channel sedang berisi minimal satu pengguna.
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags, Routes } = require('discord.js');
const { okEmbed, errorEmbed, addField } = require('../utils/embeds');

const STATUS_MAX_LENGTH = 500; // batas Discord untuk voice channel status

const ALLOWED = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.SetVoiceChannelStatus,
];

function allowed(perms) {
  return ALLOWED.some((flag) => perms?.has?.(flag));
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('voicestatus')
    .setDescription('Set a voice channel status')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .setDMPermission(false)
    .addChannelOption((opt) => opt
      .setName('channel')
      .setDescription('Voice channel to update')
      .setRequired(true)
      .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice))
    .addStringOption((opt) => opt
      .setName('text')
      .setDescription('Status text (max 500 chars)')
      .setRequired(true)
      .setMaxLength(STATUS_MAX_LENGTH)),

  async execute(interaction, ctx) {
    const { client, logger } = ctx;

    if (!allowed(interaction.memberPermissions)) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Access denied', 'Requires **Manage Channels** or **Set Voice Channel Status**.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const channel = interaction.options.getChannel('channel', true);
    const text = String(interaction.options.getString('text', true) || '').trim();

    if (!channel || (typeof channel.isVoiceBased === 'function' && !channel.isVoiceBased())) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Invalid channel', 'Pick a voice channel.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (channel.guildId && channel.guildId !== interaction.guildId) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Invalid channel', 'Voice channel must be on this server.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (!text) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Empty text', 'Enter the status text.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (text.length > STATUS_MAX_LENGTH) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Text too long', `Max ${STATUS_MAX_LENGTH} characters.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    // Syarat: minimal satu pengguna di voice channel
    if ((channel.members?.size ?? 0) < 1) {
      return interaction.reply({
        embeds: [errorEmbed(
          '⚠️ Status not updated',
          `No users in <#${channel.id}>. At least 1 user is required.`,
        )],
        flags: MessageFlags.Ephemeral,
      });
    }

    // Cek izin bot di channel (kalau cache permission tersedia)
    const botPerms = typeof channel.permissionsFor === 'function' ? channel.permissionsFor(client.user) : null;
    if (botPerms && !botPerms.has(PermissionFlagsBits.SetVoiceChannelStatus)) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Missing permission', 'Grant the bot **Set Voice Channel Status** in that channel.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    try {
      await client.rest.put(`${Routes.channel(channel.id)}/voice-status`, { body: { status: text } });
    } catch (err) {
      const status = err?.status ?? err?.rawError?.code;
      logger.warn(`[voicestatus] failed to set status in ${channel.id}: ${err?.status || err?.code || err?.message}`);
      let message = 'Failed to update the voice status. Try again shortly.';
      if (status === 403 || err?.code === 50013) message = 'Bot lacks **Set Voice Channel Status** in that channel.';
      else if (status === 429) message = 'Discord rate limited the status change. Try again in a few seconds.';
      else if (status === 404 || err?.code === 10003) message = 'Voice channel not found or not accessible.';

      return interaction.reply({
        embeds: [errorEmbed('❌ Update failed', message)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const embed = okEmbed('🔊 Voice status updated', `Status set on <#${channel.id}>.`);
    addField(embed, 'Status', `\`${text}\``, false);
    addField(embed, 'Users in channel', String(channel.members.size), true);

    logger.info(`[slash] /voicestatus <#${channel.id}> by ${interaction.user?.tag}`);
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
