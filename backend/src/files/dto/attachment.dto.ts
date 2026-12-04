export class AttachmentUploaderDto {
  id!: string;
  displayName!: string;
}

export class AttachmentDto {
  id!: string;
  taskId!: string;
  fileName!: string;
  mimeType!: string;
  size!: number;
  createdAt!: Date;
  // null once the uploader's account is deleted
  uploader!: AttachmentUploaderDto | null;
}
