import { writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';

// Writes backend/api.json from the code (npm run api:generate). The app is only built,
// never started, so nothing connects to the database: any URL will do.
process.env['DATABASE_URL'] ??= 'postgresql://unused:unused@localhost:5432/unused';

const app = await NestFactory.create(AppModule, { logger: false });
configureApp(app);
const document = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('ft_transcendence').setVersion('1.0').build());
writeFileSync(new URL('../api.json', import.meta.url), JSON.stringify(document, null, 2) + '\n');
await app.close();
