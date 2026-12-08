import type { Request } from "../shared/messages";

export function rpc<T = unknown>(req: Request): Promise<T> {
  return chrome.runtime.sendMessage(req) as Promise<T>;
}
