import type { INestApplication } from '@nestjs/common';

// What the running server and the OpenAPI generator must have in common.
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
}
