import { createServiceClient } from '@/lib/supabase/server';
import { transcriptChannelName } from './transcript-channel';

/**
 * Broadcast a transcript update for a specific call
 * Used for real-time transcript streaming
 */
export async function broadcastTranscriptUpdate({
  callId,
  transcript,
}: {
  callId: string;
  transcript: string;
}): Promise<void> {
  const channelName = transcriptChannelName(callId);
  if (!channelName) return;

  const supabase = createServiceClient();

  const channel = supabase.channel(channelName);

  try {
    // Use httpSend for REST-based delivery (no WebSocket needed in serverless)
    await channel.httpSend('call:transcript', {
      type: 'call:transcript',
      timestamp: new Date().toISOString(),
      payload: {
        call_id: callId,
        transcript,
      },
    });
  } finally {
    await supabase.removeChannel(channel);
  }
}
