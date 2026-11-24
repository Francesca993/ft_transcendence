export class CommentAuthorDto {
  id!: string;
  displayName!: string;
}

export class CommentDto {
  id!: string;
  taskId!: string;
  text!: string;
  createdAt!: Date;
  // null once the account of the author is deleted
  author!: CommentAuthorDto | null;
}
