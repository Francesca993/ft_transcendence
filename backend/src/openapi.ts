import { writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';

// Writes backend/api.json from the code (npm run api:generate). The app is only built,
// never started, so nothing connects to the database: any URL will do.
process.env['DATABASE_URL'] ??= 'postgresql://unused:unused@localhost:5432/unused';
// Placeholder used only while generating the OpenAPI specification.
process.env['JWT_ACCESS_SECRET'] ??= 'openapi-generation-only-placeholder-secret-32bytes';

for (const provider of ['FORTYTWO', 'GOOGLE']) {
  process.env[`${provider}_CLIENT_ID`] ??= 'openapi-placeholder';
  process.env[`${provider}_CLIENT_SECRET`] ??= 'openapi-placeholder';
  process.env[`${provider}_REDIRECT_URI`] ??= 'https://localhost/unused';
}

const app = await NestFactory.create(AppModule, { logger: false });
configureApp(app);
const config = new DocumentBuilder()
  .setTitle('ft_transcendence')
  .setVersion('1.0')
  .addBearerAuth()
  .addCookieAuth('oauth_state', { type: 'apiKey' }, 'oauth_state')
  .addCookieAuth('oauth_login_browser', { type: 'apiKey' }, 'oauth_login_browser')
  .build();

const document = SwaggerModule.createDocument(app, config);
writeFileSync(new URL('../api.json', import.meta.url), JSON.stringify(document, null, 2) + '\n');
await app.close();
