import type { Perm } from "../../config/blueprint.js";

export interface GwRole {
  id: string;
  name: string;
  position: number;
  managed: boolean;
}
export interface GwChannel {
  id: string;
  name: string;
  type: "category" | "text" | "other";
  parentId: string | null;
}
export interface Overwrite {
  id: string;
  type: "role" | "member";
  allow: Perm[];
  deny: Perm[];
}

/** Operaciones de Discord que necesita el instalador (implementadas por discord.js y por las pruebas). */
export interface GuildGateway {
  guildId: string;
  botUserId: string;
  botPermissions(): Perm[];
  botHighestPosition(): number;
  everyonePermissions(): Perm[];
  removeEveryonePermissions(perms: Perm[]): Promise<void>;
  roles(): Promise<GwRole[]>;
  channels(): Promise<GwChannel[]>;
  createRole(input: { name: string; color: number; hoist: boolean; permissions: Perm[] }): Promise<GwRole>;
  orderRoles(idsFromTop: string[]): Promise<void>;
  createCategory(name: string): Promise<GwChannel>;
  createText(input: { name: string; parentId: string; topic: string; overwrites: Overwrite[] }): Promise<GwChannel>;
  rename(channelId: string, name: string): Promise<void>;
  setOverwrites(channelId: string, overwrites: Overwrite[]): Promise<void>;
}
