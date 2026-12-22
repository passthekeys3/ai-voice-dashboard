import type { VoiceProvider } from './database';

export interface TranscriptUpdate {
  call_id: string;
  transcript: TranscriptLine[];
  raw_transcript: string;
}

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

export interface LiveCallDetails extends ActiveCall {
  transcript: TranscriptLine[];
  raw_transcript?: string;
  is_active: boolean;
  cost_cents?: number;
}

export interface ConnectionStatus {
  connected: boolean;
  lastConnected?: Date;
  reconnecting: boolean;
  error?: string;
}
