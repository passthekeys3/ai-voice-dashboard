import { expect, it } from 'vitest';
import { errorText } from './error-text';

it('finds the message in either error format', () => {
    expect(errorText({ error: 'Name is taken' }, 'Failed')).toBe('Name is taken');
    expect(errorText({ error: { code: 'CONFLICT', message: 'Name is taken' } }, 'Failed')).toBe('Name is taken');
});

it('falls back when there is no readable message', () => {
    for (const data of [null, undefined, {}, { error: '' }, { error: {} }, { error: { message: 5 } }, { error: null }, 'text']) {
        expect(errorText(data, 'Failed')).toBe('Failed');
    }
});
