import type { Perm } from "../src/config/blueprint.js";
import { BOT_PERMISSIONS } from "../src/config/blueprint.js";
import type { GuildGateway, GwChannel, GwRole, Overwrite } from "../src/modules/setup/gateway.js";

let counter = 0;
export const newId = () => String(100000000000000000n + BigInt(Date.now()) * 1000n + BigInt(counter++));

export class FakeGuild implements GuildGateway {
  guildId = newId();
  botUserId = newId();
  perms: Perm[] = BOT_PERMISSIONS.map((p) => p.perm);
  everyone: Perm[] = ["ViewChannel", "SendMessages", "MentionEveryone", "ManageChannels"];
  roleList: GwRole[] = [];
  channelList: GwChannel[] = [];
  overwrites = new Map<string, Overwrite[]>();
  created = { roles: 0, channels: 0 };
  botPermissions = () => this.perms;
  botHighestPosition = () => 50;
  everyonePermissions = () => this.everyone;
  async removeEveryonePermissions(remove: Perm[]) {
    this.everyone = this.everyone.filter((p) => !remove.includes(p));
  }
  async roles() {
    return [...this.roleList];
  }
  async channels() {
    return [...this.channelList];
  }
  async createRole(input: { name: string }) {
    const role = { id: newId(), name: input.name, position: 1, managed: false };
    this.roleList.push(role);
    this.created.roles++;
    return role;
  }
  async orderRoles() {}
  async createCategory(name: string) {
    const channel: GwChannel = { id: newId(), name, type: "category", parentId: null };
    this.channelList.push(channel);
    this.created.channels++;
    return channel;
  }
  async createText(input: { name: string; parentId: string; overwrites: Overwrite[] }) {
    const channel: GwChannel = { id: newId(), name: input.name, type: "text", parentId: input.parentId };
    this.channelList.push(channel);
    this.overwrites.set(channel.id, input.overwrites);
    this.created.channels++;
    return channel;
  }
  async rename(channelId: string, name: string) {
    this.channelList.find((c) => c.id === channelId)!.name = name;
  }
  async setOverwrites(channelId: string, overwrites: Overwrite[]) {
    this.overwrites.set(channelId, overwrites);
  }
}
