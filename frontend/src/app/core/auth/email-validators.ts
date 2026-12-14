import { Validators } from '@angular/forms';

export const EMAIL_MAX = 254;

const EMAIL_DOMAIN = /@[^\s@]+\.[^\s@.]{2,}$/;

export const emailValidators = [
  Validators.required,
  Validators.email,
  Validators.pattern(EMAIL_DOMAIN),
  Validators.maxLength(EMAIL_MAX),
];
