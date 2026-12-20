import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const AGENT = '11111111-1111-4111-8111-111111111111';
const SECRET = 'a'.repeat(48);
let agentRow: Record<string, unknown> | null;

vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        from: () => {
            const c: Record<string, unknown> = {};
            c.select = () => c; c.eq = () => c;
            c.single = async () => ({ data: agentRow, error: null });
            return c;
        },
    }),
}));

const backend = vi.hoisted(() => ({
    requiresEmail: false,
    openTimes: vi.fn(async () => [new Date('2026-12-22T15:00:00Z')]),
    book: vi.fn(async () => ({ ok: true, message: 'Booked for Tuesday.' })),
}));
const backendFor = vi.hoisted(() => vi.fn(async () => backend));
vi.mock('@/lib/booking/server', () => ({ bookingBackendFor: backendFor }));

import { POST } from './route';

function post(body: unknown, key: string | null = SECRET) {
    const url = `http://localhost/api/webhooks/booking/${AGENT}${key ? `?key=${key}` : ''}`;
    return POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ agentId: AGENT }) });
}

beforeEach(() => {
    backend.book.mockClear();
    backendFor.mockClear();
    agentRow = {
        id: AGENT, name: 'Front Desk', agency_id: 'ag', client_id: null,
        config: { live_booking: { enabled: true, calendar: 'google', calendar_id: 'primary', duration_minutes: 30, timezone: 'America/New_York', start_hour: 9, end_hour: 17, weekdays: [1, 2, 3, 4, 5], days_ahead: 14, secret: SECRET } },
    };
});

describe('POST /api/webhooks/booking/[agentId]', () => {
    it('rejects a missing or wrong key, and agents with booking off', async () => {
        expect((await post({ name: 'check_availability', args: {} }, null)).status).toBe(401);
        expect((await post({ name: 'check_availability', args: {} }, 'b'.repeat(48))).status).toBe(401);
        (agentRow!.config as { live_booking: { enabled: boolean } }).live_booking.enabled = false;
        expect((await post({ name: 'check_availability', args: {} })).status).toBe(401);
        expect(backendFor).not.toHaveBeenCalled();
    });

    it('answers a Retell custom function with a result', async () => {
        const res = await post({ name: 'book_appointment', args: { start_time: '2027-01-05T15:00:00Z', name: 'Ann' }, call: { direction: 'inbound', from_number: '+15555550100' } });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ result: 'Booked for Tuesday.' });
        expect(backend.book).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ann', phone: '+15555550100' }));
    });

    it('answers Vapi tool calls with results keyed by toolCallId', async () => {
        const res = await post({ message: { type: 'tool-calls', toolCallList: [{ id: 'tc1', function: { name: 'check_availability', arguments: {} } }] } });
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.results).toHaveLength(1);
        expect(body.results[0].toolCallId).toBe('tc1');
        expect(body.results[0].result).toContain('start_time: 2026-12-22T15:00:00.000Z');
    });

    it('tells the agent to take a message when the calendar is not connected', async () => {
        backendFor.mockResolvedValueOnce(null as never);
        const res = await post({ name: 'check_availability', args: {} });
        expect((await res.json()).result).toContain('take a message');
    });
});
