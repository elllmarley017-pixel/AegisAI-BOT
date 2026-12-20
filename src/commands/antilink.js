'use strict';

/**
 * /antilink #channel on/off [action] [exempt_role]
 * Hanya untuk Administrator / Manage Server.
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { okEmbed, errorEmbed, addField } = require('../utils/embeds');

const ACTION_LABEL = {
  none: 'delete only',
  kick: 'delete + kick',
  ban: 'delete + ban',
};

async function deny(interaction) {
  const payload = {
    embeds: [errorEmbed('❌ Access denied', 'Requires **Administrator** or **Manage Server**.')],
    flags: MessageFlags.Ephemeral,
  };
  return interaction.replied || interaction.deferred ? interaction.followUp(payload) : interaction.reply(payload);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('antilink')
    .setDescription('Toggle Anti-Link on a channel')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addChannelOption((opt) => opt
      .setName('channel')
      .setDescription('Channel to monitor')
      .setRequired(true)
      .addChannelTypes(
        ChannelType.GuildText,
        ChannelType.GuildAnnouncement,
        ChannelType.GuildVoice,
        ChannelType.GuildStageVoice,
      ))
    .addStringOption((opt) => opt
      .setName('state')
      .setDescription('on / off')
      .setRequired(true)
      .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }))
    .addStringOption((opt) => opt
      .setName('action')
      .setDescription('Punishment for link senders (default: delete only)')
      .addChoices(
        { name: 'none — delete only', value: 'none' },
        { name: 'kick — delete + kick', value: 'kick' },
        { name: 'ban — delete + ban', value: 'ban' },
      ))
    .addRoleOption((opt) => opt
      .setName('exempt_role')
      .setDescription('Role exempt from Anti-Link')),

  async execute(interaction, ctx) {
    const { store, logger } = ctx;
    const perms = interaction.memberPermissions;

    if (!perms?.has(PermissionFlagsBits.Administrator) && !perms?.has(PermissionFlagsBits.ManageGuild)) {
      return deny(interaction);
    }

    const channel = interaction.options.getChannel('channel', true);
    const state = interaction.options.getString('state', true);
    const action = interaction.options.getString('action');
    const exemptRole = interaction.options.getRole('exempt_role');

    // Validasi channel
    if (!channel) {
      return interaction.reply({ embeds: [errorEmbed('❌ Invalid channel', 'Channel not found.')], flags: MessageFlags.Ephemeral });
    }
    if (channel.guildId && channel.guildId !== interaction.guildId) {
      return interaction.reply({ embeds: [errorEmbed('❌ Invalid channel', 'Channel must be on this server.')], flags: MessageFlags.Ephemeral });
    }
    if (typeof channel.isTextBased === 'function' && !channel.isTextBased()) {
      return interaction.reply({ embeds: [errorEmbed('❌ Invalid channel', 'Anti-Link only works on text channels.')], flags: MessageFlags.Ephemeral });
    }

    const enabled = state === 'on';
    store.setChannel(interaction.guildId, channel.id, enabled);

    if (action) store.setAction(interaction.guildId, action);
    if (exemptRole) store.addExemptRole(interaction.guildId, exemptRole.id);

    const guildAction = store.getAction(interaction.guildId);
    const exemptRoles = store.getExemptRoles(interaction.guildId);
    const activeChannels = store.listChannels(interaction.guildId);

    const embed = okEmbed(
      enabled ? '🛡️ Anti-Link enabled' : '🛡️ Anti-Link disabled',
      enabled
        ? `Channel <#${channel.id}> is now monitored. Link messages are deleted automatically.`
        : `Channel <#${channel.id}> is no longer monitored.`,
    );
    addField(embed, 'Channel', `<#${channel.id}>`, true);
    addField(embed, 'Status', enabled ? '`ON`' : '`OFF`', true);
    addField(embed, 'Moderation action', `\`${guildAction}\` (${ACTION_LABEL[guildAction]})`, false);
    addField(embed, 'Role excluded', exemptRoles.length ? exemptRoles.map((id) => `<@&${id}>`).join(', ') : '—', false);
    addField(embed, 'Active channel', activeChannels.length ? activeChannels.map((id) => `<#${id}>`).join(', ') : '—', false);
    addField(embed, 'Exempt', 'Administrator · Manage Server · Manage Messages · exempt roles', false);

    logger.info(`[slash] /antilink ${state} <#${channel.id}> by ${interaction.user?.tag} (action=${guildAction})`);

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
