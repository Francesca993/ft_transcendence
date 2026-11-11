import { ArgumentsHost, BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function run(exception: unknown) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const host = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(exception, host);
  return { status: res.status.mock.calls[0]?.[0], body: res.json.mock.calls[0]?.[0] };
}

describe('AllExceptionsFilter', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('keeps the code of a domain error', () => {
    const { status, body } = run(new NotFoundException({ code: 'TASK_NOT_FOUND', message: 'Task not found' }));
    expect(status).toBe(404);
    expect(body).toEqual({ statusCode: 404, code: 'TASK_NOT_FOUND', message: 'Task not found' });
  });

  it('derives the code from the status when there is none', () => {
    const { body } = run(new NotFoundException('Missing'));
    expect(body).toEqual({ statusCode: 404, code: 'NOT_FOUND', message: 'Missing' });
  });

  it('passes validation details through', () => {
    const { body } = run(new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: ['email must be an email'] }));
    expect(body.details).toEqual(['email must be an email']);
  });

  it('hides the details of an unexpected error', () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { status, body } = run(new Error('db password is hunter2'));
    expect(status).toBe(500);
    expect(body).toEqual({ statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' });
  });
});
