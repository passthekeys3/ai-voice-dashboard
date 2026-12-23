import { describe, expect, it } from 'vitest';
import type { AuthUser } from '@/types';
import { DEFAULT_CLIENT_PERMISSIONS } from '@/types/database';
import { getUserPermissions } from './permissions';

const everything = Object.fromEntries(Object.keys(DEFAULT_CLIENT_PERMISSIONS).map((key) => [key, true]));
const as = (role: string, permissions: object = everything) =>
    getUserPermissions({ profile: { role }, agency: {}, client: { permissions } } as unknown as AuthUser);

describe('getUserPermissions', () => {
    it('gives a client admin what the agency allowed', () => {
        expect(as('client_admin')).toEqual(everything);
        expect(as('client_admin', { can_manage_integrations: false }).can_manage_integrations).toBe(false);
    });

    it('never lets a client member change agents or integrations, whatever the agency allowed', () => {
        expect(as('client_member')).toEqual({
            ...everything,
            can_edit_agents: false,
            can_create_agents: false,
            can_manage_integrations: false,
        });
    });

    it('gives agency staff everything', () => {
        expect(as('agency_member', {})).toEqual(everything);
    });
});
