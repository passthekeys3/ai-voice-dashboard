import type { NextRequest } from 'next/server';
import { handleCrmTrigger } from '@/lib/triggers/crm';

// POST /api/ghl/trigger-call - A GoHighLevel workflow starts a call. Authorization: Bearer <key from Settings>
export async function POST(request: NextRequest) {
    return handleCrmTrigger(request, 'ghl');
}
