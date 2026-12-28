/** Permisos del bot: siempre por ID de rol o usuario, nunca por nombre. */
export enum Level {
  Member = 0,
  Mod = 1,
  Admin = 2,
  Owner = 3,
}

export interface Actor {
  id: string;
  roleIds: string[];
}

export interface StaffIds {
  guildOwnerId: string;
  ownerIds: string[];
  ownerRoleId: string;
  adminRoleId?: string;
  modRoleId?: string;
}

export function levelOf(actor: Actor, ids: StaffIds): Level {
  if (actor.id === ids.guildOwnerId || ids.ownerIds.includes(actor.id) || actor.roleIds.includes(ids.ownerRoleId)) {
    return Level.Owner;
  }
  if (ids.adminRoleId && actor.roleIds.includes(ids.adminRoleId)) return Level.Admin;
  if (ids.modRoleId && actor.roleIds.includes(ids.modRoleId)) return Level.Mod;
  return Level.Member;
}

export const canMentionEveryone = (level: Level) => level >= Level.Admin;

/** Nadie actúa sobre alguien con nivel igual o superior. */
export const canActOn = (actor: Level, target: Level) => actor >= Level.Mod && actor > target;
