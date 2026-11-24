import { BadRequestException } from '@nestjs/common';
import { createValidationPipe } from '../../common/pipes/validation.pipe.js';
import { ActivityReportQueryDto } from './activity-report-query.dto.js';

const validate = async (value: object) =>
  (await createValidationPipe().transform(value, { type: 'query', metatype: ActivityReportQueryDto })) as ActivityReportQueryDto;

describe('activity report query', () => {
  it('needs no parameter', async () => {
    expect(await validate({})).toEqual({});
  });

  it('reads the period as dates and keeps the time zone as it is', async () => {
    const query = await validate({ from: '2026-03-01T00:00:00.000Z', to: '2026-03-31T23:59:59.999Z', timeZone: 'Europe/Rome' });

    expect(query).toEqual({
      from: new Date('2026-03-01T00:00:00.000Z'),
      to: new Date('2026-03-31T23:59:59.999Z'),
      timeZone: 'Europe/Rome',
    });
  });

  it.each([
    { from: 'yesterday' },
    { to: 'not a date' },
    { from: ['2026-03-01', '2026-03-02'] },
    { timeZone: 5 },
    { timeZone: ['Europe/Rome', 'UTC'] },
    { timeZone: 'x'.repeat(65) },
    { orgId: 'injected' },
    { interval: 'week' },
  ])('rejects invalid, repeated or unknown parameters: %j', async (override) => {
    await expect(validate(override)).rejects.toBeInstanceOf(BadRequestException);
  });
});
