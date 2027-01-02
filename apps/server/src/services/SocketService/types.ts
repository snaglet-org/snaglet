export interface SocketSession {
  id: string;
  agentId: string;
  threadId: string;
  participantAgentIds: string[];
  createdAt: number;
}
