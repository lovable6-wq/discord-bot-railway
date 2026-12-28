/** Reglas de AutoMod nativo. Nunca modifica reglas que ya existían. */
import {
  AutoModerationActionType,
  AutoModerationRuleEventType,
  AutoModerationRuleTriggerType as Trigger,
  type AutoModerationRuleCreateOptions,
  type Guild,
} from "discord.js";

export async function ensureAutoMod(guild: Guild, alertChannelId: string | undefined, exemptRoles: string[]) {
  const existing = await guild.autoModerationRules.fetch();
  const actions = [
    { type: AutoModerationActionType.BlockMessage },
    ...(alertChannelId
      ? [{ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: alertChannelId } }]
      : []),
  ];
  const wanted: Pick<AutoModerationRuleCreateOptions, "name" | "triggerType" | "triggerMetadata">[] = [
    {
      name: "NOX · palabras prohibidas",
      triggerType: Trigger.Keyword,
      triggerMetadata: { keywordFilter: ["*free nitro*", "*nitro gratis*", "*discord.gift/*"] },
    },
    { name: "NOX · spam de menciones", triggerType: Trigger.MentionSpam, triggerMetadata: { mentionTotalLimit: 5 } },
    { name: "NOX · spam", triggerType: Trigger.Spam },
  ];
  const created: string[] = [];
  const failed: string[] = [];
  for (const rule of wanted) {
    // Discord solo permite una regla de spam y una de menciones por servidor.
    const present = existing.some(
      (r) => r.name === rule.name || (rule.triggerType !== Trigger.Keyword && r.triggerType === rule.triggerType),
    );
    if (present) continue;
    try {
      await guild.autoModerationRules.create({
        ...rule,
        eventType: AutoModerationRuleEventType.MessageSend,
        actions,
        exemptRoles,
        enabled: true,
      });
      created.push(rule.name);
    } catch (error) {
      failed.push(`${rule.name}: ${(error as Error).message}`);
    }
  }
  return { created, failed };
}
