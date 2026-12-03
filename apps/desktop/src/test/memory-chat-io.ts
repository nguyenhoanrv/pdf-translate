import type { ChatIO } from "../state/chat";
import type { ChatFile } from "../translate/sidecar";

/** chat.json files kept in memory, by folder; `breakLoads` makes every read fail (a broken file). */
export function memoryIO(initial: Record<string, unknown> = {}) {
  const files: Record<string, ChatFile> = { ...(initial as Record<string, ChatFile>) };
  const writes: string[] = [];
  let broken: string | null = null;
  const io: ChatIO = {
    load: async (dir) => {
      if (broken) throw new Error(broken);
      return files[dir] ?? { version: 2, messages: [] };
    },
    save: async (dir, chat) => {
      files[dir] = JSON.parse(JSON.stringify(chat));
      writes.push(dir);
    },
  };
  return { io, files, writes, breakLoads: (m: string) => (broken = m) };
}
