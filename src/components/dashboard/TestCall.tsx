'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Phone, PhoneOff, Mic, MicOff, Loader2, PhoneOutgoing, CheckCircle2 } from 'lucide-react';
import type { RetellWebClient as BaseRetellWebClient } from 'retell-client-js-sdk';
import type { VoiceProvider } from '@/types';
import { vapiErrorMessage } from '@/lib/providers/vapi-error';
import { subscribeToCallTranscript } from '@/lib/realtime/subscribe-transcript';
import { errorText } from '@/lib/error-text';

// Extend the SDK type with methods that exist at runtime but aren't in the type definitions
interface RetellWebClient extends BaseRetellWebClient {
    muteMicrophone?: () => void;
    unmuteMicrophone?: () => void;
}

// Vapi SDK type (dynamically imported)
interface VapiInstance {
    start: (assistantId: string) => Promise<unknown>;
    stop: () => void;
    setMuted: (muted: boolean) => void;
    isMuted: () => boolean;
    on: (event: string, callback: (...args: unknown[]) => void) => void;
    removeAllListeners: () => void;
}

// The last transcript line can arrive after the call has ended
const TRANSCRIPT_GRACE_MS = 10_000;

interface TestCallProps {
    agentId: string;
    agentName: string;
    provider: VoiceProvider;
}

export function TestCall({ agentId, agentName, provider }: TestCallProps) {
    const retellClientRef = useRef<RetellWebClient | null>(null);
    const vapiClientRef = useRef<VapiInstance | null>(null);
    const [sdkLoaded, setSdkLoaded] = useState(false);
    const [isCallActive, setIsCallActive] = useState(false);
    const [isConnecting, setIsConnecting] = useState(false);
    const [isMuted, setIsMuted] = useState(false);
    const [transcript, setTranscript] = useState<{ role: string; content: string }[]>([]);
    const [error, setError] = useState<string | null>(null);
    const connectionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isCallInFlightRef = useRef(false);
    const stopTranscriptRef = useRef<(() => void) | null>(null);
    const transcriptTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isMountedRef = useRef(true);

    // Bland outbound call state
    const [phoneNumber, setPhoneNumber] = useState('');
    const [blandCallId, setBlandCallId] = useState<string | null>(null);
    const [blandCallStatus, setBlandCallStatus] = useState<string | null>(null);

    const isBland = provider === 'bland';
    const supportsBrowserCall = provider === 'retell' || provider === 'vapi';

    const stopTranscript = useCallback(() => {
        if (transcriptTimerRef.current) {
            clearTimeout(transcriptTimerRef.current);
            transcriptTimerRef.current = null;
        }
        stopTranscriptRef.current?.();
        stopTranscriptRef.current = null;
    }, []);

    const stopTranscriptSoon = useCallback(() => {
        if (!stopTranscriptRef.current || transcriptTimerRef.current) return;
        transcriptTimerRef.current = setTimeout(stopTranscript, TRANSCRIPT_GRACE_MS);
    }, [stopTranscript]);

    // Load the appropriate SDK on mount
    useEffect(() => {
        const loadSDK = async () => {
            try {
                if (provider === 'retell') {
                    const { RetellWebClient } = await import('retell-client-js-sdk');
                    retellClientRef.current = new RetellWebClient();
                    setSdkLoaded(true);
                } else if (provider === 'vapi') {
                    // Vapi SDK is loaded lazily when the call starts
                    // (it needs the public key which comes from the API)
                    setSdkLoaded(true);
                } else if (provider === 'bland') {
                    // Bland uses outbound phone calls — no client SDK needed
                    setSdkLoaded(true);
                }
            } catch (err) {
                console.error('[TestCall] Failed to load SDK:', err);
                setSdkLoaded(false);
                setError('Failed to load call SDK. Please refresh the page.');
            }
        };
        loadSDK();

        // Cleanup on unmount
        return () => {
            if (retellClientRef.current) {
                retellClientRef.current.stopCall();
                retellClientRef.current.removeAllListeners();
            }
            if (vapiClientRef.current) {
                vapiClientRef.current.stop();
                vapiClientRef.current.removeAllListeners();
                vapiClientRef.current = null;
            }
            if (connectionTimeoutRef.current) {
                clearTimeout(connectionTimeoutRef.current);
                connectionTimeoutRef.current = null;
            }
        };
    }, [provider]);

    // Stop listening for the transcript on unmount
    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
            stopTranscript();
        };
    }, [stopTranscript]);

    const startRetellCall = useCallback(async () => {
        const response = await fetch(`/api/agents/${agentId}/webcall`, { method: 'POST' });
        const result = await response.json();
        if (!response.ok) {
            throw new Error(errorText(result, 'Failed to create call'));
        }
        const accessToken = result.data?.access_token;
        const _callId = result.data?.call_id;

        if (!accessToken) {
            throw new Error('No access token received from server');
        }

        const client = retellClientRef.current;
        if (!client) {
            throw new Error('Retell SDK not loaded. Please refresh the page.');
        }

        // Remove any previous listeners
        client.removeAllListeners();

        // Connection timeout
        if (connectionTimeoutRef.current) clearTimeout(connectionTimeoutRef.current);
        connectionTimeoutRef.current = setTimeout(() => {
            if (!retellClientRef.current) return;
            console.error('[TestCall] Connection timed out after 15 seconds');
            setError('Connection timed out. Check your microphone permissions and try again.');
            setIsConnecting(false);
            try { retellClientRef.current.stopCall(); } catch { /* ignore */ }
            stopTranscript();
            connectionTimeoutRef.current = null;
        }, 15000);

        // Event listeners
        client.on('call_started', () => {
            if (connectionTimeoutRef.current) {
                clearTimeout(connectionTimeoutRef.current);
                connectionTimeoutRef.current = null;
            }
            setIsCallActive(true);
            setIsConnecting(false);
        });

        client.on('call_ended', () => {
            stopTranscriptSoon();
            setIsCallActive(false);
            setIsConnecting(false);
            isCallInFlightRef.current = false;
        });

        client.on('error', (err: Error) => {
            console.error('[TestCall] SDK error:', err);
            stopTranscriptSoon();
            setError(err.message || 'Call failed');
            setIsCallActive(false);
            setIsConnecting(false);
            isCallInFlightRef.current = false;
        });

        // The SDK sends no transcript; it comes from our server over Supabase Realtime
        if (isMountedRef.current) {
            stopTranscriptRef.current = subscribeToCallTranscript(result.data?.transcript_channel, setTranscript);
        }

        // SDK 3.x joins v3 web calls with the call id, transport and ICE servers too
        await client.startCall({
            accessToken,
            ...(_callId ? { callId: _callId } : {}),
            ...(result.data?.transport ? { transport: result.data.transport } : {}),
            ...(Array.isArray(result.data?.ice_servers) ? { iceServers: result.data.ice_servers } : {}),
        });
    }, [agentId, stopTranscript, stopTranscriptSoon]);

    const startVapiCall = useCallback(async () => {
        // Get the public key and assistant ID from our API
        const response = await fetch(`/api/agents/${agentId}/webcall`, { method: 'POST' });
        const result = await response.json();
        if (!response.ok) {
            throw new Error(errorText(result, 'Failed to create call'));
        }
        const publicKey = result.data?.vapi_public_key;
        const assistantId = result.data?.assistant_id;

        if (!publicKey || !assistantId) {
            throw new Error('Missing Vapi public key or assistant ID. Check your Vapi settings.');
        }

        // Dynamically import and create Vapi SDK instance
        const VapiModule = await import('@vapi-ai/web');
        const VapiClass = VapiModule.default;
        const vapiClient = new VapiClass(publicKey) as VapiInstance;
        vapiClientRef.current = vapiClient;

        // Connection timeout
        if (connectionTimeoutRef.current) clearTimeout(connectionTimeoutRef.current);
        connectionTimeoutRef.current = setTimeout(() => {
            console.error('[TestCall] Connection timed out after 15 seconds');
            setError('Connection timed out. Check your microphone permissions and try again.');
            setIsConnecting(false);
            try {
                vapiClientRef.current?.stop();
                vapiClientRef.current?.removeAllListeners();
                vapiClientRef.current = null;
            } catch { /* ignore */ }
            connectionTimeoutRef.current = null;
        }, 15000);

        // Event listeners
        vapiClient.on('call-start', () => {
            if (connectionTimeoutRef.current) {
                clearTimeout(connectionTimeoutRef.current);
                connectionTimeoutRef.current = null;
            }
            setIsCallActive(true);
            setIsConnecting(false);
        });

        vapiClient.on('call-end', () => {
            setIsCallActive(false);
            setIsConnecting(false);
            isCallInFlightRef.current = false;
        });

        vapiClient.on('error', (err: unknown) => {
            if (connectionTimeoutRef.current) {
                clearTimeout(connectionTimeoutRef.current);
                connectionTimeoutRef.current = null;
            }
            const errorMsg = vapiErrorMessage(err);
            console.error('[TestCall] Vapi error:', errorMsg);
            setError(errorMsg);
            setIsCallActive(false);
            setIsConnecting(false);
            isCallInFlightRef.current = false;
        });

        vapiClient.on('message', (message: unknown) => {
            const msg = message as { type?: string; role?: string; transcript?: string; transcriptType?: string };
            if (msg.type === 'transcript' && msg.transcriptType === 'final') {
                setTranscript(prev => [
                    ...prev,
                    {
                        role: msg.role === 'assistant' ? 'agent' : 'user',
                        content: msg.transcript || '',
                    }
                ]);
            }
        });

        // Start the call
        await vapiClient.start(assistantId);
    }, [agentId]);

    const startBlandCall = useCallback(async () => {
        if (!phoneNumber.trim()) {
            throw new Error('Please enter a phone number');
        }

        const response = await fetch(`/api/agents/${agentId}/webcall`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone_number: phoneNumber.trim() }),
        });

        const result = await response.json();
        if (!response.ok) {
            throw new Error(errorText(result, 'Failed to initiate call'));
        }

        setBlandCallId(result.data?.call_id || null);
        setBlandCallStatus(result.data?.status || 'queued');
        setIsCallActive(true);
    }, [agentId, phoneNumber]);

    const startCall = async () => {
        // Ref-based guard prevents concurrent calls even with stale closures
        if (isCallInFlightRef.current) return;
        isCallInFlightRef.current = true;

        // Drop the previous call's subscription so a late line can't show up in this one
        stopTranscript();
        setIsConnecting(true);
        setError(null);
        setTranscript([]);
        setIsMuted(false);
        setBlandCallId(null);
        setBlandCallStatus(null);

        // Check microphone permissions for browser-based calls
        if (supportsBrowserCall) {
            try {
                await navigator.mediaDevices.getUserMedia({ audio: true });
            } catch {
                setError('Microphone access is required for test calls. Please allow microphone access in your browser settings and try again.');
                setIsConnecting(false);
                isCallInFlightRef.current = false;
                return;
            }
        }

        try {
            if (provider === 'retell') {
                await startRetellCall();
            } else if (provider === 'vapi') {
                await startVapiCall();
            } else if (provider === 'bland') {
                await startBlandCall();
                setIsConnecting(false);
            }
        } catch (err) {
            console.error('[TestCall] Error:', err);
            stopTranscript();
            setError(err instanceof Error ? err.message : 'Failed to start call');
            setIsConnecting(false);
            isCallInFlightRef.current = false;
        }
    };

    const endCall = () => {
        // Clear any pending connection timeout
        if (connectionTimeoutRef.current) {
            clearTimeout(connectionTimeoutRef.current);
            connectionTimeoutRef.current = null;
        }
        if (provider === 'retell') {
            retellClientRef.current?.stopCall();
            stopTranscriptSoon();
        } else if (provider === 'vapi') {
            vapiClientRef.current?.stop();
            vapiClientRef.current?.removeAllListeners();
            vapiClientRef.current = null;
        }
        // Bland calls can't be ended from the browser (they end when the phone hangs up)
        setIsCallActive(false);
        setIsConnecting(false);
        isCallInFlightRef.current = false;
    };

    const toggleMute = () => {
        if (provider === 'retell') {
            const client = retellClientRef.current;
            if (client) {
                if (isMuted) {
                    client.unmuteMicrophone?.();
                } else {
                    client.muteMicrophone?.();
                }
                setIsMuted(!isMuted);
            }
        } else if (provider === 'vapi') {
            const client = vapiClientRef.current;
            if (client) {
                client.setMuted(!isMuted);
                setIsMuted(!isMuted);
            }
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Phone className="h-5 w-5" />
                    Test Call
                </CardTitle>
                <CardDescription>
                    {isBland
                        ? `Call your phone from ${agentName}`
                        : `Make a test call to ${agentName}`
                    }
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                {/* Bland: Phone number input */}
                {isBland && !isCallActive && (
                    <div className="space-y-2">
                        <Input
                            type="tel"
                            placeholder="+1 (555) 123-4567"
                            value={phoneNumber}
                            onChange={(e) => setPhoneNumber(e.target.value)}
                            disabled={isConnecting}
                            className="text-sm"
                        />
                        <p className="text-xs text-muted-foreground">
                            Enter your phone number and the agent will call you
                        </p>
                    </div>
                )}

                {/* Controls */}
                <div className="flex items-center gap-4">
                    {!isCallActive ? (
                        <Button
                            onClick={startCall}
                            disabled={isConnecting || !sdkLoaded || (isBland && !phoneNumber.trim())}
                            variant="default"
                            className="bg-green-700 hover:bg-green-800 text-white"
                        >
                            {isConnecting ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    {isBland ? 'Calling...' : 'Connecting...'}
                                </>
                            ) : (
                                <>
                                    {isBland ? (
                                        <PhoneOutgoing className="mr-2 h-4 w-4" />
                                    ) : (
                                        <Phone className="mr-2 h-4 w-4" />
                                    )}
                                    {isBland ? 'Call My Phone' : 'Start Test Call'}
                                </>
                            )}
                        </Button>
                    ) : (
                        <>
                            {supportsBrowserCall && (
                                <>
                                    <Button
                                        onClick={endCall}
                                        variant="destructive"
                                    >
                                        <PhoneOff className="mr-2 h-4 w-4" />
                                        End Call
                                    </Button>
                                    <Button
                                        onClick={toggleMute}
                                        variant="outline"
                                    >
                                        {isMuted ? (
                                            <>
                                                <MicOff className="mr-2 h-4 w-4" />
                                                Unmute
                                            </>
                                        ) : (
                                            <>
                                                <Mic className="mr-2 h-4 w-4" />
                                                Mute
                                            </>
                                        )}
                                    </Button>
                                </>
                            )}
                            {isBland && (
                                <div className="flex flex-col gap-2">
                                    <p className="text-xs text-muted-foreground">
                                        The call is active on your phone. Hang up your phone to end it.
                                    </p>
                                    <Button
                                        onClick={() => {
                                            setIsCallActive(false);
                                            setBlandCallId(null);
                                            setBlandCallStatus(null);
                                            isCallInFlightRef.current = false;
                                        }}
                                        variant="outline"
                                    >
                                        <CheckCircle2 className="mr-2 h-4 w-4" />
                                        Done
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* Bland call status */}
                {isBland && isCallActive && blandCallId && (
                    <div className="flex items-center gap-2 text-sm">
                        <CheckCircle2 className="h-4 w-4 text-green-600" />
                        <span className="text-muted-foreground">
                            Call initiated ({blandCallStatus}). Your phone should ring shortly.
                        </span>
                    </div>
                )}

                {/* Error */}
                {error && (
                    <div className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950 p-3 rounded-lg">
                        {error}
                    </div>
                )}

                {/* Live Transcript (browser calls only) */}
                {supportsBrowserCall && (isCallActive || transcript.length > 0) && (
                    <div className="space-y-2">
                        <p className="text-sm font-medium">Live Transcript</p>
                        <div className="max-h-48 overflow-y-auto bg-slate-50 dark:bg-slate-900 rounded-lg p-3 space-y-2">
                            {transcript.length === 0 ? (
                                <p className="text-sm text-muted-foreground">
                                    Waiting for conversation...
                                </p>
                            ) : (
                                transcript.map((msg, i) => (
                                    <div key={i} className="text-sm">
                                        <span className={`font-medium ${msg.role === 'agent' ? 'text-blue-700 dark:text-blue-400' : 'text-green-700 dark:text-green-400'}`}>
                                            {msg.role === 'agent' ? 'Agent' : 'You'}:
                                        </span>{' '}
                                        <span className="text-muted-foreground">{msg.content}</span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}

                {/* Status Indicator (browser calls only) */}
                {supportsBrowserCall && isCallActive && (
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 bg-green-500 rounded-full animate-pulse" />
                        <span className="text-sm text-muted-foreground">Call in progress</span>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
