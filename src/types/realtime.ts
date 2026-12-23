import type { VoiceProvider } from './database';

export interface TranscriptLine {
  speaker: 'agent' | 'user';
  text: string;
  timestamp?: string;
}

export interface ActiveCall {
  id: string;
  external_id: string;
  agent_id: string;
  agent_name: string;
  status: string;
  started_at: string;
  duration_seconds: number;
  from_number?: string;
  to_number?: string;
  direction: string;
  provider: VoiceProvider;
}

export interface ConnectionStatus {
  connected: boolean;
  lastConnected?: Date;
  reconnecting: boolean;
  error?: string;
}
