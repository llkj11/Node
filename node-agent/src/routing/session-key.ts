export type PeerInfo = {
  type: "dm" | "group" | "channel";
  id: string;
};

export function buildSessionKey(agentId: string, peer: PeerInfo): string {
  return `agent:${agentId}:${peer.type}:${peer.id}`;
}
