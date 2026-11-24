import { BadRequestException } from '@nestjs/common';
import { createValidationPipe } from '../../common/pipes/validation.pipe.js';
import { CreateCommentDto } from './create-comment.dto.js';

const validate = (value: object) => createValidationPipe().transform(value, { type: 'body', metatype: CreateCommentDto });

describe('comment input', () => {
  it('trims the text and keeps what is inside it', async () => {
    expect(await validate({ text: '  first line\n\nsecond line  ' })).toMatchObject({ text: 'first line\n\nsecond line' });
  });

  it('accepts the longest text', async () => {
    await expect(validate({ text: 'x'.repeat(2000) })).resolves.toBeDefined();
  });

  it.each([{}, { text: '' }, { text: '   \n ' }, { text: 'x'.repeat(2001) }, { text: 5 }, { text: null }, { text: 'ok', authorId: 'injected' }, { text: 'ok', taskId: 'injected' }])(
    'rejects invalid or server-controlled input: %j',
    async (input) => {
      await expect(validate(input)).rejects.toBeInstanceOf(BadRequestException);
    },
  );
});
