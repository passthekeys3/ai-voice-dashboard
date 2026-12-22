import { describe, it, expect } from 'vitest';
import { agencyNameOrDefault } from './agency-name';

describe('agencyNameOrDefault', () => {
    it('uses the given name, cleaned', () => {
        expect(agencyNameOrDefault('  <b>Bright</b> Voice ', 'Sam Lee')).toBe('bBright/b Voice');
    });

    it('falls back to the person when it is blank', () => {
        expect(agencyNameOrDefault('', 'Sam Lee')).toBe("Sam Lee's Agency");
        expect(agencyNameOrDefault('<>', 'Sam Lee')).toBe("Sam Lee's Agency");
    });
});
