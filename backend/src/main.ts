import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';
import { AttachmentsService } from './files/attachments.service.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  // Before requests are accepted. OpenAPI generation builds the app too and must not touch the volume.
  await app.get(AttachmentsService).recover();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
