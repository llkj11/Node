import type { PeerInfo } from "./session-key.js";

export type RouteResult = {
  agentId: string;
  sessionKey: string;
};

export function resolveRoute(agentId: string, peer: PeerInfo): RouteResult {
  return {
    agentId,
    sessionKey: `agent:${agentId}:${peer.type}:${peer.id}`
  };
}
